#include "spoolbuddy_web.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <string>
#include <vector>

#include "ArduinoJson.h"

#include <esp_chip_info.h>
#include <esp_crt_bundle.h>
#include <esp_heap_caps.h>
#include <esp_http_client.h>
#include <esp_netif.h>
#include <esp_ota_ops.h>
#include <esp_system.h>
#include <nvs.h>

#include "esphome/core/alloc_helpers.h"
#include "esphome/core/application.h"
#include "esphome/core/defines.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"
#include "esphome/core/version.h"
#if defined(USE_TIME_TIMEZONE)
#include "esphome/components/time/posix_tz.h"
#endif
#include "esphome/components/wifi/wifi_component.h"
#include "esphome/components/web_server_base/web_server_base.h"
#include "../bambuddy_api/bambuddy_api.h"
#ifdef USE_LABEL_PRINTER
#include "../label_printer/label_printer.h"
#endif
#include "web_assets.h"
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

namespace esphome {
namespace spoolbuddy_web {

static const char *const TAG = "spoolbuddy_web";

// WiFi credentials persisted independently of ESPHome's config-hash-keyed
// preferences. A GitHub release binary is built with secrets.yaml.example
// (placeholder SSID/password) and a different ESPHome version, so its WiFi
// preferences are not found. Keeping a copy in our stable NVS namespace lets
// the release build restore the device's real WiFi after an OTA reboot.
static const char *const NVS_WIFI_NS = "spoolbuddy";
static const char *const NVS_WIFI_SSID = "wifi_ssid";
static const char *const NVS_WIFI_PASS = "wifi_pass";
static const char *const NVS_TIMEZONE = "timezone";
static const char *const NVS_LANGUAGE = "language";
static const char *const WIFI_PLACEHOLDER_SSID = "YourWiFiSSID";

static std::string normalize_language_(const std::string &raw) {
  size_t a = 0, b = raw.size();
  auto is_space = [](unsigned char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; };
  while (a < b && is_space(static_cast<unsigned char>(raw[a]))) a++;
  while (b > a && is_space(static_cast<unsigned char>(raw[b - 1]))) b--;
  std::string out;
  for (size_t i = a; i < b; i++) {
    char c = raw[i];
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
    out += c;
  }
  return out;
}

static bool nvs_read_string_(nvs_handle_t h, const char *key, std::string &out) {
  out.clear();
  size_t len = 0;
  if (nvs_get_str(h, key, nullptr, &len) != ESP_OK || len <= 1) return false;
  std::string v(len, '\0');
  if (nvs_get_str(h, key, &v[0], &len) != ESP_OK) return false;
  if (!v.empty() && v.back() == '\0') v.pop_back();
  out = std::move(v);
  return true;
}

static void wifi_credentials_save_nvs_(const std::string &ssid, const std::string &password) {
  if (ssid.empty() || ssid == WIFI_PLACEHOLDER_SSID) return;
  nvs_handle_t h;
  if (nvs_open(NVS_WIFI_NS, NVS_READWRITE, &h) != ESP_OK) return;
  std::string old_ssid, old_pass;
  const bool same = nvs_read_string_(h, NVS_WIFI_SSID, old_ssid) &&
                    nvs_read_string_(h, NVS_WIFI_PASS, old_pass) &&
                    old_ssid == ssid && old_pass == password;
  if (!same) {
    nvs_set_str(h, NVS_WIFI_SSID, ssid.c_str());
    nvs_set_str(h, NVS_WIFI_PASS, password.c_str());
    nvs_commit(h);
    ESP_LOGI(TAG, "WiFi credentials saved to NVS for OTA fallback");
  }
  nvs_close(h);
}

// Returns true once this build has usable WiFi credentials. Called once at
// setup with restore_from_nvs=true, then periodically from loop() with false:
// at setup the WiFi component may not have selected its station entry yet
// (get_sta() then returns an empty AP), so seeding NVS has to be retried once
// the connection is up. The periodic pass also persists credentials changed
// from the display Settings > WiFi page.
static bool sync_wifi_credentials_nvs_(bool restore_from_nvs) {
  if (wifi::global_wifi_component == nullptr) return false;
  const wifi::WiFiAP current = wifi::global_wifi_component->get_sta();
  const std::string cur_ssid(current.get_ssid().c_str(), current.get_ssid().size());
  const std::string cur_pass(current.get_password().c_str(), current.get_password().size());

  std::string stored_ssid, stored_pass;
  bool have_stored = false;
  nvs_handle_t h;
  if (nvs_open(NVS_WIFI_NS, NVS_READONLY, &h) == ESP_OK) {
    std::string s, p;
    if (nvs_read_string_(h, NVS_WIFI_SSID, s) && !s.empty() && s != WIFI_PLACEHOLDER_SSID) {
      stored_ssid = s;
      nvs_read_string_(h, NVS_WIFI_PASS, stored_pass);
      have_stored = true;
    }
    nvs_close(h);
  }

  if (cur_ssid.empty() || cur_ssid == WIFI_PLACEHOLDER_SSID) {
    if (restore_from_nvs && have_stored) {
      ESP_LOGI(TAG, "Restoring WiFi credentials from NVS (%s)", stored_ssid.c_str());
      wifi::global_wifi_component->save_wifi_sta(stored_ssid.c_str(), stored_pass.c_str());
      return true;
    }
    return false;
  }
  // This build has real compiled/saved credentials; keep the OTA copy in sync.
  if (!have_stored || stored_ssid != cur_ssid || stored_pass != cur_pass) {
    wifi_credentials_save_nvs_(cur_ssid, cur_pass);
  }
  return true;
}

// ── tiny JSON helpers ───────────────────────────────────────────────────────

struct TimezoneOption {
  const char *name;
  const char *posix;
};

// Keep in sync with web/src/lib/timezones.ts (and the web UI dropdown).
static const TimezoneOption TIMEZONE_OPTIONS[] = {
    {"Europe/Berlin", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Vienna", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Zurich", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Amsterdam", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Brussels", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Paris", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Madrid", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Rome", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Stockholm", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Oslo", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Copenhagen", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Warsaw", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Prague", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/Budapest", "CET-1CEST,M3.5.0,M10.5.0/3"},
    {"Europe/London", "GMT0BST,M3.5.0/1,M10.5.0"},
    {"Europe/Dublin", "IST-1GMT0,M10.5.0,M3.5.0/1"},
    {"Europe/Lisbon", "WET0WEST,M3.5.0/1,M10.5.0"},
    {"Europe/Athens", "EET-2EEST,M3.5.0/3,M10.5.0/4"},
    {"Europe/Helsinki", "EET-2EEST,M3.5.0/3,M10.5.0/4"},
    {"Europe/Bucharest", "EET-2EEST,M3.5.0/3,M10.5.0/4"},
    {"Europe/Kyiv", "EET-2EEST,M3.5.0/3,M10.5.0/4"},
    {"Europe/Istanbul", "<+03>-3"},
    {"Europe/Moscow", "MSK-3"},
    {"UTC", "UTC0"},
    {"America/New_York", "EST5EDT,M3.2.0,M11.1.0"},
    {"America/Chicago", "CST6CDT,M3.2.0,M11.1.0"},
    {"America/Denver", "MST7MDT,M3.2.0,M11.1.0"},
    {"America/Los_Angeles", "PST8PDT,M3.2.0,M11.1.0"},
    {"America/Phoenix", "MST7"},
    {"America/Toronto", "EST5EDT,M3.2.0,M11.1.0"},
    {"America/Mexico_City", "CST6"},
    {"America/Sao_Paulo", "<-03>3"},
    {"America/Argentina/Buenos_Aires", "<-03>3"},
    {"Asia/Tokyo", "JST-9"},
    {"Asia/Seoul", "KST-9"},
    {"Asia/Shanghai", "CST-8"},
    {"Asia/Hong_Kong", "HKT-8"},
    {"Asia/Singapore", "<+08>-8"},
    {"Asia/Kolkata", "IST-5:30"},
    {"Asia/Dubai", "<+04>-4"},
    {"Asia/Bangkok", "<+07>-7"},
    {"Asia/Jakarta", "WIB-7"},
    {"Australia/Sydney", "AEST-10AEDT,M10.1.0,M4.1.0/3"},
    {"Australia/Melbourne", "AEST-10AEDT,M10.1.0,M4.1.0/3"},
    {"Australia/Brisbane", "AEST-10"},
    {"Australia/Perth", "AWST-8"},
    {"Pacific/Auckland", "NZST-12NZDT,M9.5.0,M4.1.0/3"},
    {"Africa/Johannesburg", "SAST-2"},
    {"Africa/Cairo", "EET-2EEST,M4.5.5/0,M10.5.4/24"},
    {"Africa/Lagos", "WAT-1"},
};

static const TimezoneOption *find_timezone_option(const std::string &name) {
  for (const auto &opt : TIMEZONE_OPTIONS) {
    if (name == opt.name) return &opt;
  }
  return nullptr;
}

#if defined(USE_TIME_TIMEZONE)
// Minimal runtime POSIX TZ parser (mirrors ESPHome's codegen parser /
// aioesphomeapi.posix_tz) so the Web UI can change the timezone without
// rebuilding firmware. Supports name, std/dst offsets and M/J/n DST rules.
static bool tz_parse_uint_(const std::string &s, size_t &pos, int &out) {
  if (pos >= s.size() || !std::isdigit((unsigned char) s[pos])) return false;
  int v = 0;
  while (pos < s.size() && std::isdigit((unsigned char) s[pos])) {
    v = v * 10 + (s[pos] - '0');
    pos++;
    if (v > 1000000) return false;
  }
  out = v;
  return true;
}

static bool tz_skip_name_(const std::string &s, size_t &pos) {
  if (pos >= s.size()) return false;
  if (s[pos] == '<') {
    pos++;
    while (pos < s.size() && s[pos] != '>') pos++;
    if (pos >= s.size()) return false;
    pos++;
    return true;
  }
  size_t start = pos;
  while (pos < s.size() && std::isalpha((unsigned char) s[pos])) pos++;
  return pos - start >= 3;
}

static bool tz_parse_offset_(const std::string &s, size_t &pos, int32_t &out) {
  int sign = 1;
  if (pos < s.size() && (s[pos] == '-' || s[pos] == '+')) {
    if (s[pos] == '-') sign = -1;
    pos++;
  }
  int hours = 0, minutes = 0, seconds = 0;
  if (!tz_parse_uint_(s, pos, hours)) return false;
  if (pos < s.size() && s[pos] == ':') {
    pos++;
    if (!tz_parse_uint_(s, pos, minutes)) return false;
    if (pos < s.size() && s[pos] == ':') {
      pos++;
      if (!tz_parse_uint_(s, pos, seconds)) return false;
    }
  }
  out = (int32_t) sign * (hours * 3600 + minutes * 60 + seconds);
  return true;
}

static bool tz_parse_rule_(const std::string &s, size_t &pos, time::DSTRule &rule) {
  rule = {};
  if (pos >= s.size()) return false;
  char c = s[pos];
  if (c == 'M' || c == 'm') {
    pos++;
    int month = 0, week = 0, dow = 0;
    if (!tz_parse_uint_(s, pos, month) || month < 1 || month > 12) return false;
    if (pos >= s.size() || s[pos] != '.') return false;
    pos++;
    if (!tz_parse_uint_(s, pos, week) || week < 1 || week > 5) return false;
    if (pos >= s.size() || s[pos] != '.') return false;
    pos++;
    if (!tz_parse_uint_(s, pos, dow) || dow > 6) return false;
    rule.type = time::DSTRuleType::MONTH_WEEK_DAY;
    rule.month = (uint8_t) month;
    rule.week = (uint8_t) week;
    rule.day_of_week = (uint8_t) dow;
  } else if (c == 'J' || c == 'j') {
    pos++;
    int day = 0;
    if (!tz_parse_uint_(s, pos, day) || day < 1 || day > 365) return false;
    rule.type = time::DSTRuleType::JULIAN_NO_LEAP;
    rule.day = (uint16_t) day;
  } else if (std::isdigit((unsigned char) c)) {
    int day = 0;
    if (!tz_parse_uint_(s, pos, day) || day > 365) return false;
    rule.type = time::DSTRuleType::DAY_OF_YEAR;
    rule.day = (uint16_t) day;
  } else {
    return false;
  }
  rule.time_seconds = 2 * 3600;
  if (pos < s.size() && s[pos] == '/') {
    pos++;
    int32_t t = 0;
    if (!tz_parse_offset_(s, pos, t)) return false;
    rule.time_seconds = t;
  }
  return true;
}

static bool parse_posix_tz_(const std::string &s, time::ParsedTimezone &out) {
  out = {};
  if (s.empty()) return false;
  size_t pos = 0;
  if (!tz_skip_name_(s, pos)) return false;
  if (pos >= s.size() || (!std::isdigit((unsigned char) s[pos]) && s[pos] != '+' && s[pos] != '-')) {
    return false;
  }
  if (!tz_parse_offset_(s, pos, out.std_offset_seconds)) return false;
  if (pos >= s.size()) return true;
  if (s[pos] == ',') return false;
  if (!std::isalpha((unsigned char) s[pos]) && s[pos] != '<') return true;
  if (!tz_skip_name_(s, pos)) return false;
  if (pos < s.size() && s[pos] != ',' &&
      (std::isdigit((unsigned char) s[pos]) || s[pos] == '+' || s[pos] == '-')) {
    if (!tz_parse_offset_(s, pos, out.dst_offset_seconds)) return false;
  } else {
    out.dst_offset_seconds = out.std_offset_seconds - 3600;
  }
  if (pos >= s.size() || s[pos] != ',') return true;
  pos++;
  if (!tz_parse_rule_(s, pos, out.dst_start)) return false;
  if (pos >= s.size() || s[pos] != ',') return false;
  pos++;
  if (!tz_parse_rule_(s, pos, out.dst_end)) return false;
  return true;
}
#endif

static bool apply_timezone_posix_(const std::string &posix) {
#if defined(USE_TIME_TIMEZONE)
  time::ParsedTimezone tz{};
  if (!parse_posix_tz_(posix, tz)) return false;
  time::set_global_tz(tz);
#endif
  return true;
}

static void js_escape(std::string &out, const std::string &s) {
  out += '"';
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          snprintf(buf, sizeof(buf), "\\u%04x", c);
          out += buf;
        } else {
          out += static_cast<char>(c);
        }
    }
  }
  out += '"';
}

class Obj {
 public:
  Obj &str(const char *k, const std::string &v) {
    key_(k);
    js_escape(s_, v);
    return *this;
  }
  Obj &cstr(const char *k, const char *v) { return str(k, v ? std::string(v) : std::string()); }
  Obj &num(const char *k, long long v) {
    key_(k);
    s_ += std::to_string(v);
    return *this;
  }
  Obj &dbl(const char *k, float v, int prec = 1) {
    key_(k);
    if (std::isfinite(v)) {
      char b[32];
      snprintf(b, sizeof(b), "%.*f", prec, static_cast<double>(v));
      s_ += b;
    } else {
      s_ += "null";
    }
    return *this;
  }
  Obj &boolean(const char *k, bool v) {
    key_(k);
    s_ += v ? "true" : "false";
    return *this;
  }
  Obj &raw(const char *k, const std::string &j) {
    key_(k);
    s_ += j;
    return *this;
  }
  Obj &null(const char *k) {
    key_(k);
    s_ += "null";
    return *this;
  }
  std::string done() {
    s_ += '}';
    return std::move(s_);
  }

 private:
  void key_(const char *k) {
    if (!first_) s_ += ',';
    first_ = false;
    s_ += '"';
    s_ += k;
    s_ += "\":";
  }
  std::string s_{"{"};
  bool first_{true};
};

static std::string arr(const std::vector<std::string> &items) {
  std::string o = "[";
  for (size_t i = 0; i < items.size(); i++) {
    if (i) o += ',';
    o += items[i];
  }
  o += ']';
  return o;
}

static std::string location_wled_json(const bambuddy_api::LocationWledConfig &wc) {
  if (!wc.present) return "null";
  Obj o;
  o.str("url", wc.url);
  o.num("segment", wc.segment);
  o.num("first_led", wc.first_led);
  o.num("led_count", wc.led_count);
  return o.done();
}

static std::string wled_config_json(const bambuddy_api::WledConfigState &st) {
  Obj o;
  o.boolean("loaded", st.loaded);
  o.boolean("loading", st.loading);
  o.boolean("saving", st.saving);
  o.str("error", st.error);
  o.num("generation", st.generation);
  Obj c;
  c.boolean("enabled", st.config.enabled);
  c.num("brightness", st.config.brightness);
  c.str("color", st.config.color);
  c.boolean("spool_color", st.config.spool_color);
  o.raw("config", c.done());
  return o.done();
}

static std::string wled_test_json(const bambuddy_api::WledTestResult &st) {
  Obj o;
  o.boolean("running", st.running);
  o.boolean("done", st.done);
  o.boolean("ok", st.ok);
  o.str("url", st.url);
  o.str("message", st.message);
  o.str("name", st.name);
  o.str("version", st.version);
  o.num("leds", st.leds);
  o.num("max_segments", st.max_segments);
  o.num("generation", st.generation);
  return o.done();
}

static const char *backend_state_name(bambuddy_api::BackendState s) {
  switch (s) {
    case bambuddy_api::BackendState::CONNECTING: return "connecting";
    case bambuddy_api::BackendState::REGISTERED: return "registered";
    case bambuddy_api::BackendState::ERROR: return "error";
    default: return "disconnected";
  }
}

static const char *tag_state_name(bambuddy_api::TagState s) {
  switch (s) {
    case bambuddy_api::TagState::MATCHES: return "matches";
    case bambuddy_api::TagState::DIFFERS: return "differs";
    case bambuddy_api::TagState::NEEDS_REWRITE: return "needs_rewrite";
    case bambuddy_api::TagState::OLDER_FORMAT: return "older_format";
    default: return "none";
  }
}

static const char *tag_write_stage_name(bambuddy_api::TagWriteStage s) {
  switch (s) {
    case bambuddy_api::TagWriteStage::REQUESTING: return "requesting";
    case bambuddy_api::TagWriteStage::WAITING: return "waiting";
    case bambuddy_api::TagWriteStage::WRITING: return "writing";
    case bambuddy_api::TagWriteStage::DONE: return "done";
    case bambuddy_api::TagWriteStage::FAILED: return "failed";
    default: return "none";
  }
}

static const char *lookup_state_name(bambuddy_api::SpoolLookup::State s) {
  switch (s) {
    case bambuddy_api::SpoolLookup::LOADING: return "loading";
    case bambuddy_api::SpoolLookup::FOUND: return "found";
    case bambuddy_api::SpoolLookup::NOT_FOUND: return "not_found";
    case bambuddy_api::SpoolLookup::FAILED: return "failed";
    default: return "idle";
  }
}

// ── simple JSON body parsing (flat objects only) ────────────────────────────

static bool find_json_value(const std::string &body, const char *key, size_t &pos) {
  std::string pat = "\"";
  pat += key;
  pat += "\"";
  size_t k = body.find(pat);
  if (k == std::string::npos) return false;
  size_t colon = body.find(':', k + pat.size());
  if (colon == std::string::npos) return false;
  pos = colon + 1;
  while (pos < body.size() && (body[pos] == ' ' || body[pos] == '\t' || body[pos] == '\r' || body[pos] == '\n')) pos++;
  return pos < body.size();
}

static bool json_get_string(const std::string &body, const char *key, std::string &out) {
  size_t pos;
  if (!find_json_value(body, key, pos) || body[pos] != '"') return false;
  pos++;
  out.clear();
  while (pos < body.size()) {
    char c = body[pos++];
    if (c == '"') return true;
    if (c == '\\' && pos < body.size()) {
      char e = body[pos++];
      switch (e) {
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        default: out += e; break;
      }
    } else {
      out += c;
    }
  }
  return false;
}

static bool json_get_string_array(const std::string &body, const char *key, std::vector<std::string> &out) {
  out.clear();
  size_t pos;
  if (!find_json_value(body, key, pos) || body[pos] != '[') return false;
  pos++;
  while (pos < body.size()) {
    while (pos < body.size()) {
      char c = body[pos];
      if (c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == ',') pos++;
      else break;
    }
    if (pos >= body.size()) return false;
    if (body[pos] == ']') return true;
    if (body[pos] != '"') return false;
    pos++;
    std::string s;
    bool closed = false;
    while (pos < body.size()) {
      char c = body[pos++];
      if (c == '"') {
        closed = true;
        break;
      }
      if (c == '\\' && pos < body.size()) {
        char e = body[pos++];
        switch (e) {
          case 'n': s += '\n'; break;
          case 'r': s += '\r'; break;
          case 't': s += '\t'; break;
          default: s += e; break;
        }
      } else {
        s += c;
      }
    }
    if (!closed) return false;
    out.push_back(std::move(s));
    if (out.size() > 32) return false;
  }
  return false;
}

static bool json_get_number(const std::string &body, const char *key, double &out) {
  size_t pos;
  if (!find_json_value(body, key, pos)) return false;
  char *end = nullptr;
  out = strtod(body.c_str() + pos, &end);
  return end != body.c_str() + pos;
}

static bool json_get_bool(const std::string &body, const char *key, bool &out) {
  size_t pos;
  if (!find_json_value(body, key, pos)) return false;
  if (body.compare(pos, 4, "true") == 0) { out = true; return true; }
  if (body.compare(pos, 5, "false") == 0) { out = false; return true; }
  return false;
}

static bool json_get_int_array(const std::string &body, const char *key, std::vector<int> &out) {
  out.clear();
  size_t pos;
  if (!find_json_value(body, key, pos)) return false;
  if (body[pos] != '[') return false;
  pos++;
  while (pos < body.size()) {
    while (pos < body.size()) {
      char c = body[pos];
      if (c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == ',') pos++;
      else break;
    }
    if (pos >= body.size()) return false;
    if (body[pos] == ']') return true;
    size_t start = pos;
    if (body[pos] == '-') pos++;
    if (pos >= body.size() || !std::isdigit((unsigned char) body[pos])) return false;
    while (pos < body.size() && std::isdigit((unsigned char) body[pos])) pos++;
    if (pos < body.size() && body[pos] != ']' && body[pos] != ',' &&
        body[pos] != ' ' && body[pos] != '\t' && body[pos] != '\r' && body[pos] != '\n') {
      return false;
    }
    long v = strtol(body.c_str() + start, nullptr, 10);
    if (v > 0 && out.size() <= 512) out.push_back((int) v);
  }
  return false;
}

// ── device / network helpers ────────────────────────────────────────────────

static std::string netif_ip(const char *ifkey) {
  esp_netif_ip_info_t info;
  esp_netif_t *netif = esp_netif_get_handle_from_ifkey(ifkey);
  if (netif && esp_netif_get_ip_info(netif, &info) == ESP_OK && info.ip.addr != 0) {
    char buf[16];
    snprintf(buf, sizeof(buf), IPSTR, IP2STR(&info.ip));
    return std::string(buf);
  }
  return "";
}

static std::string chip_name() {
  esp_chip_info_t info;
  esp_chip_info(&info);
  char buf[48];
  snprintf(buf, sizeof(buf), "%s rev %d.%d", CONFIG_IDF_TARGET, info.revision / 100, info.revision % 100);
  return std::string(buf);
}

static std::string action_ok(const std::string &message = "") {
  Obj o;
  o.boolean("ok", true);
  if (!message.empty()) o.str("message", message);
  return o.done();
}

static std::string action_error(const std::string &message) {
  Obj o;
  o.boolean("ok", false);
  o.str("error", message);
  return o.done();
}

// ── lifecycle ───────────────────────────────────────────────────────────────

// OTA: local raw upload (POST /api/ota/upload) + GitHub release

static esp_ota_handle_t s_up_handle = 0;
static const esp_partition_t *s_up_part = nullptr;
static bool s_up_active = false;
static bool s_up_ok = false;
static bool s_up_failed = false;
static char s_up_error[96] = "";
static size_t s_up_written = 0;
static size_t s_up_total = 0;
static uint8_t s_up_pct = 0;
static uint32_t s_up_last_chunk_ms = 0;

static void ota_report_(bambuddy_api::BambuddyAPIComponent *api, uint8_t phase,
                        uint8_t pct, const char *msg) {
  if (api != nullptr) api->set_ota_status(phase, pct, msg ? msg : "");
}

static void ota_upload_fail(bambuddy_api::BambuddyAPIComponent *api, const char *msg) {
  s_up_failed = true;
  s_up_ok = false;
  s_up_active = false;
  snprintf(s_up_error, sizeof(s_up_error), "%s", msg ? msg : "Update fehlgeschlagen");
  ota_report_(api, bambuddy_api::OTA_FAILED, s_up_pct, s_up_error);
}

static std::string ota_current_version() {
  std::string v;
#ifdef ESPHOME_PROJECT_VERSION
  v = ESPHOME_PROJECT_VERSION;
#endif
  // GitHub release tags use a leading "v" (e.g. v3.0.4); keep the internal
  // display/comparison form without it so "v" is never doubled.
  while (!v.empty() && (v[0] == 'v' || v[0] == 'V')) v.erase(v.begin());
  return v;
}

// Release assets (see .github/workflows/esphome-compile.yml):
//   factory image: BambuTagger-SpoolBuddy-<Variant>.bin
//   OTA app image: firmware-<variant>.bin (variant lowercase, '-' separators)
static std::string ota_variant_name() {
  std::string proj;
#ifdef ESPHOME_PROJECT_NAME
  proj = ESPHOME_PROJECT_NAME;
#endif
  std::string friendly = App.get_friendly_name().str();
  std::string name = "WT32-SC01-Plus";
  if (proj == "espoolbuddy.scale") {
    name = "Scale";
  } else if (proj == "espoolbuddy.console_lite") {
    name = "Lite";
  } else if (proj == "espoolbuddy.console_scale") {
    name = "WT32-SC01-Plus-Scale";
  } else if (proj == "espoolbuddy.console_scale_hx711") {
    // Single WT32-SC01 Plus release image (local HX711 scale + M220/CT221B).
    name = "WT32-SC01-Plus";
  } else if (proj == "spoolbuddy.console" || friendly.find("Panda Touch") != std::string::npos) {
    name = "PandaTouch";
  } else if (friendly.find("8048S070") != std::string::npos) {
    name = "Sunton-ESP32-8048S070";
  } else if (friendly.find("8048S043") != std::string::npos) {
    name = "Sunton-ESP32-8048S043";
  }
  return name;
}

static std::string ota_asset_for(const std::string &variant, const char *suffix) {
  std::string v = variant;
  if (suffix != nullptr && suffix[0] != '\0') {
    v += "-";
    v += suffix;
  }
  for (char &c : v) {
    if (c == '_') c = '-';
    c = (char) tolower((unsigned char) c);
  }
  return "firmware-" + v + ".bin";
}

static std::vector<std::string> ota_asset_candidates() {
  const std::string variant = ota_variant_name();
  std::vector<std::string> out;
#ifdef USE_LABEL_PRINTER
  if (label_printer::global_label_printer != nullptr) {
    const int count = label_printer::global_label_printer->printer_count();
    if (count > 1) {
      out.push_back(ota_asset_for(variant, "LabelPrinter"));
    } else if (count == 1) {
      const char *nm = label_printer::global_label_printer->printer_name(0);
      std::string name = nm ? nm : "";
      for (char &c : name) c = (char) tolower((unsigned char) c);
      if (name.find("m220") != std::string::npos)
        out.push_back(ota_asset_for(variant, "LabelPrinter"));
      else if (name.find("ct221") != std::string::npos)
        out.push_back(ota_asset_for(variant, "LabelPrinter"));
      else if (name.find("brother") != std::string::npos || name.find("ql") != std::string::npos)
        out.push_back(ota_asset_for(variant, "BrotherQL"));
    }
  }
#endif
  // Fallback to the plain variant when a release carries no label-printer asset.
  out.push_back(ota_asset_for(variant, nullptr));
  return out;
}

static std::string ota_asset_name() {
  auto names = ota_asset_candidates();
  return names.empty() ? std::string("firmware.bin") : names.front();
}

static bool ota_ver_newer(const std::string &aIn, const std::string &bIn) {
  auto strip = [](std::string s) {
    while (!s.empty() && (s[0] == 'v' || s[0] == 'V')) s.erase(s.begin());
    return s;
  };
  std::string a = strip(aIn), b = strip(bIn);
  int va[3] = {0, 0, 0}, vb[3] = {0, 0, 0};
  auto parse = [](const std::string &s, int out[3]) {
    int comp = 0;
    for (char c : s) {
      if (c == '.') { if (++comp >= 3) break; }
      else if (c >= '0' && c <= '9') out[comp] = out[comp] * 10 + (c - '0');
    }
  };
  parse(a, va);
  parse(b, vb);
  for (int i = 0; i < 3; i++) {
    if (va[i] != vb[i]) return va[i] > vb[i];
  }
  return false;
}

static bool ota_json_string(const std::string &s, const char *key, std::string &out) {
  std::string needle = std::string("\"") + key + "\":\"";
  size_t p = s.find(needle);
  if (p == std::string::npos) return false;
  p += needle.size();
  size_t e = s.find('"', p);
  if (e == std::string::npos) return false;
  out = s.substr(p, e - p);
  return true;
}

static bool ota_find_asset(const std::string &body, const std::string &assetName,
                           std::string &urlOut, int &sizeOut) {
  std::string needle = "\"name\":\"" + assetName + "\"";
  size_t p = body.find(needle);
  if (p == std::string::npos) return false;
  const char *uk = "\"browser_download_url\":\"";
  size_t u = body.find(uk, p);
  if (u == std::string::npos) return false;
  u += strlen(uk);
  size_t ue = body.find('"', u);
  if (ue == std::string::npos) return false;
  urlOut = body.substr(u, ue - u);
  sizeOut = 0;
  size_t sp = body.find("\"size\":", p);
  if (sp != std::string::npos && sp < ue + 512) sizeOut = atoi(body.c_str() + sp + 7);
  return true;
}

static bool ota_find_release_asset(const std::string &body, std::string &urlOut, int &sizeOut) {
  for (const auto &name : ota_asset_candidates()) {
    if (ota_find_asset(body, name, urlOut, sizeOut)) return true;
  }
  return false;
}

static bool ota_http_get_text(const char *url, std::string &out) {
  esp_http_client_config_t cfg = {};
  cfg.url = url;
  cfg.timeout_ms = 20000;
  cfg.buffer_size = 2048;
  cfg.max_redirection_count = 5;
  cfg.crt_bundle_attach = esp_crt_bundle_attach;
  cfg.skip_cert_common_name_check = true;
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  if (c == nullptr) return false;
  esp_http_client_set_header(c, "User-Agent", "BambuTagger-SpoolBuddy");
  esp_http_client_set_header(c, "Accept", "application/vnd.github+json");
  bool ok = false;
  if (esp_http_client_open(c, 0) == ESP_OK) {
    esp_http_client_fetch_headers(c);
    if (esp_http_client_get_status_code(c) == 200) {
      char buf[512];
      int r = 0;
      ok = true;
      while ((r = esp_http_client_read(c, buf, sizeof(buf))) > 0) {
        out.append(buf, static_cast<size_t>(r));
        if (out.size() > 200000) break;
      }
      if (r < 0) ok = false;
    }
    esp_http_client_close(c);
  }
  esp_http_client_cleanup(c);
  return ok;
}

struct OtaHttpContext {
  std::string location;
};

static bool ota_header_is(const char *key, const char *want) {
  if (key == nullptr) return false;
  size_t i = 0;
  for (; want[i] != '\0'; i++) {
    if (key[i] == '\0' || tolower((unsigned char) key[i]) != want[i]) return false;
  }
  return key[i] == '\0';
}

static esp_err_t ota_http_event_handler(esp_http_client_event_t *evt) {
  auto *ctx = static_cast<OtaHttpContext *>(evt->user_data);
  if (ctx != nullptr && evt->event_id == HTTP_EVENT_ON_HEADER &&
      ota_header_is(evt->header_key, "location")) {
    ctx->location = evt->header_value != nullptr ? evt->header_value : "";
  }
  return ESP_OK;
}

static std::string ota_resolve_url(const std::string &base, const std::string &loc) {
  if (loc.rfind("http://", 0) == 0 || loc.rfind("https://", 0) == 0) return loc;
  size_t scheme = base.find("://");
  if (scheme == std::string::npos) return loc;
  size_t host_end = base.find('/', scheme + 3);
  std::string origin = host_end == std::string::npos ? base : base.substr(0, host_end);
  if (!loc.empty() && loc[0] == '/') return origin + loc;
  return origin + "/" + loc;
}

static bool ota_http_download(const std::string &url, std::string &errOut, size_t &writtenOut,
                              size_t totalHint = 0,
                              const std::function<void(size_t, size_t)> &onProgress = nullptr) {
  // GitHub release asset URLs answer 302 to a signed objects.githubusercontent.com
  // URL. esp_http_client_open() does not follow redirects itself, so follow
  // Location hops manually (same scheme/cert settings for the target).
  std::string current_url = url;
  esp_http_client_handle_t c = nullptr;
  bool got_file = false;
  for (int hop = 0; hop < 6; hop++) {
    OtaHttpContext ctx;
    esp_http_client_config_t cfg = {};
    cfg.url = current_url.c_str();
    cfg.timeout_ms = 30000;
    cfg.buffer_size = 2048;
    // GitHub's signed redirect URL is long; the default 512-byte TX buffer
    // fails with "Out of buffer" while building the request line.
    cfg.buffer_size_tx = 4096;
    cfg.max_redirection_count = 0;
    cfg.disable_auto_redirect = true;
    cfg.crt_bundle_attach = esp_crt_bundle_attach;
    cfg.skip_cert_common_name_check = true;
    cfg.event_handler = ota_http_event_handler;
    cfg.user_data = &ctx;
    c = esp_http_client_init(&cfg);
    if (c == nullptr) { errOut = "HTTP-Client konnte nicht erstellt werden"; return false; }
    esp_http_client_set_header(c, "User-Agent", "BambuTagger-SpoolBuddy");
    if (esp_http_client_open(c, 0) != ESP_OK) {
      esp_http_client_cleanup(c);
      errOut = "Download-Verbindung fehlgeschlagen";
      return false;
    }
    esp_http_client_fetch_headers(c);
    int status = esp_http_client_get_status_code(c);
    bool redirect = (status == 301 || status == 302 || status == 303 ||
                     status == 307 || status == 308);
    if (redirect) {
      if (ctx.location.empty()) {
        esp_http_client_close(c);
        esp_http_client_cleanup(c);
        errOut = "Download-Weiterleitung ohne Ziel";
        return false;
      }
      if (hop == 5) {
        esp_http_client_close(c);
        esp_http_client_cleanup(c);
        errOut = "Zu viele Download-Weiterleitungen";
        return false;
      }
      ESP_LOGI(TAG, "OTA download redirect %d -> %s", status, ctx.location.c_str());
      current_url = ota_resolve_url(current_url, ctx.location);
      esp_http_client_close(c);
      esp_http_client_cleanup(c);
      c = nullptr;
      continue;
    }
    if (status != 200) {
      esp_http_client_close(c);
      esp_http_client_cleanup(c);
      errOut = "Download-Fehler (HTTP " + std::to_string(status) + ")";
      return false;
    }
    got_file = true;
    break;
  }
  if (!got_file || c == nullptr) {
    if (c != nullptr) {
      esp_http_client_close(c);
      esp_http_client_cleanup(c);
    }
    errOut = "Zu viele Download-Weiterleitungen";
    return false;
  }
  // ESPHome's own OTA backend marks the running image valid before starting a
  // new update; without this a web update soon after boot fails with
  // ESP_ERR_OTA_ROLLBACK_INVALID_STATE (safe mode confirms after 60 s).
  esp_ota_mark_app_valid_cancel_rollback();
  const esp_partition_t *part = esp_ota_get_next_update_partition(nullptr);
  if (part == nullptr) {
    esp_http_client_close(c);
    esp_http_client_cleanup(c);
    errOut = "Keine OTA-Partition gefunden";
    return false;
  }
  esp_ota_handle_t h = 0;
  esp_err_t e = esp_ota_begin(part, OTA_SIZE_UNKNOWN, &h);
  if (e != ESP_OK) {
    esp_http_client_close(c);
    esp_http_client_cleanup(c);
    errOut = esp_err_to_name(e);
    return false;
  }
  char buf[2048];
  size_t written = 0;
  bool ok = true;
  int r = 0;
  while ((r = esp_http_client_read(c, buf, sizeof(buf))) > 0) {
    e = esp_ota_write(h, buf, static_cast<size_t>(r));
    if (e != ESP_OK) {
      errOut = esp_err_to_name(e);
      ok = false;
      break;
    }
    written += static_cast<size_t>(r);
    if (onProgress != nullptr) onProgress(written, totalHint);
  }
  if (r < 0) { errOut = "Download-Lesefehler"; ok = false; }
  if (ok && written == 0) { errOut = "Leere Firmware-Datei"; ok = false; }
  esp_http_client_close(c);
  esp_http_client_cleanup(c);
  if (ok) {
    e = esp_ota_end(h);
    if (e != ESP_OK) { errOut = esp_err_to_name(e); ok = false; }
  } else {
    esp_ota_abort(h);
  }
  if (ok) {
    e = esp_ota_set_boot_partition(part);
    if (e != ESP_OK) { errOut = esp_err_to_name(e); ok = false; }
  }
  writtenOut = written;
  ESP_LOGI(TAG, "OTA download %s: %u bytes (%s)", ok ? "OK" : "FAILED", (unsigned)written,
           ok ? "" : errOut.c_str());
  return ok;
}

void SpoolBuddyWeb::handle_ota_check_() {
  ESP_LOGI(TAG, "OTA check requested (asset %s)", ota_asset_name().c_str());
  std::string cur = ota_current_version();
  std::string body;
  if (!ota_http_get_text("https://api.github.com/repos/VID-PRO/BambuTagger-SpoolBuddy/releases/latest", body)) {
    this->response_code_ = 502;
    this->response_body_ = action_error("GitHub-Release konnte nicht abgefragt werden.");
    return;
  }
  std::string tag, url;
  int size = 0;
  if (!ota_json_string(body, "tag_name", tag) || tag.empty()) {
    this->response_code_ = 502;
    this->response_body_ = action_error("Kein Release-Tag gefunden.");
    return;
  }
  if (!ota_find_release_asset(body, url, size)) {
    this->response_code_ = 404;
    this->response_body_ = action_error("Release enthält keine passende OTA-Firmware (" + ota_asset_name() + ").");
    return;
  }
  Obj o;
  o.boolean("ok", true);
  o.cstr("current", ("v" + cur).c_str());
  o.cstr("latest", tag.c_str());
  o.boolean("update", ota_ver_newer(tag, cur));
  o.num("size", size);
  this->response_code_ = 200;
  this->response_body_ = o.done();
}

struct OtaGithubResult {
  SemaphoreHandle_t done{nullptr};
  int code{500};
  std::string body;
  bool reboot{false};
};

struct OtaGithubTaskArg {
  OtaGithubResult *result;
  bambuddy_api::BambuddyAPIComponent *api;
};

static void ota_github_task_(void *arg) {
  auto *task_arg = static_cast<OtaGithubTaskArg *>(arg);
  OtaGithubResult *res = task_arg->result;
  auto *api = task_arg->api;
  delete task_arg;
  const char *release_url =
      "https://api.github.com/repos/VID-PRO/BambuTagger-SpoolBuddy/releases/latest";
  std::string cur = ota_current_version();
  std::string body;
  if (!ota_http_get_text(release_url, body)) {
    res->code = 502;
    res->body = action_error("GitHub-Release konnte nicht abgefragt werden.");
    ota_report_(api, bambuddy_api::OTA_FAILED, 0, "GitHub release not reachable");
    goto done;
  }
  {
    std::string tag, url;
    int size = 0;
    if (!ota_json_string(body, "tag_name", tag) || tag.empty()) {
      res->code = 502;
      res->body = action_error("Kein Release-Tag gefunden.");
      ota_report_(api, bambuddy_api::OTA_FAILED, 0, "No release tag found");
      goto done;
    }
    if (!ota_ver_newer(tag, cur)) {
      res->code = 409;
      res->body = action_error("Bereits aktuell.");
      if (api != nullptr) api->clear_ota_status();
      goto done;
    }
    if (!ota_find_release_asset(body, url, size)) {
      res->code = 404;
      res->body = action_error("Release enth\u00e4lt keine passende OTA-Firmware (" + ota_asset_name() + ").");
      ota_report_(api, bambuddy_api::OTA_FAILED, 0, "No matching firmware in release");
      goto done;
    }
    ESP_LOGI(TAG, "OTA GitHub update start: %s -> %s", cur.c_str(), tag.c_str());
    ota_report_(api, bambuddy_api::OTA_DOWNLOADING, 0, "Downloading update...");
    std::string err;
    size_t written = 0;
    int last_pct = 0;
    auto progress = [&](size_t w, size_t total) {
      int pct = total > 0 ? (int) ((w * 100) / total) : 0;
      if (pct > 99) pct = 99;
      if (pct != last_pct) {
        last_pct = pct;
        ota_report_(api, bambuddy_api::OTA_DOWNLOADING, (uint8_t) pct, "Downloading update...");
      }
    };
    if (!ota_http_download(url, err, written, size > 0 ? (size_t) size : 0, progress)) {
      res->code = 500;
      res->body = action_error(err.empty() ? "Update fehlgeschlagen" : err);
      ota_report_(api, bambuddy_api::OTA_FAILED, (uint8_t) last_pct,
                  err.empty() ? "Update failed" : err.c_str());
      goto done;
    }
    ota_report_(api, bambuddy_api::OTA_DONE, 100, "Update installed. Rebooting...");
    Obj o;
    o.boolean("ok", true);
    o.boolean("reboot", true);
    o.cstr("tag", tag.c_str());
    o.num("size", static_cast<long long>(written));
    res->code = 200;
    res->body = o.done();
    res->reboot = true;
  }
done:
  xSemaphoreGive(res->done);
  vTaskDelete(nullptr);
}

void SpoolBuddyWeb::handle_ota_github_request_(AsyncWebServerRequest *request) {
  auto *result = new OtaGithubResult();
  result->done = xSemaphoreCreateBinary();
  if (result->done == nullptr) {
    delete result;
    this->send_json_(request, 500, action_error("OTA-Task konnte nicht erstellt werden"));
    return;
  }
  if (this->api_ != nullptr)
    this->api_->set_ota_status(bambuddy_api::OTA_PREPARING, 0, "Checking for update...");
  auto *arg = new OtaGithubTaskArg{result, this->api_};
  if (xTaskCreate(&ota_github_task_, "ota_github", 16384, arg, 5, nullptr) != pdPASS) {
    delete arg;
    vSemaphoreDelete(result->done);
    delete result;
    ota_report_(this->api_, bambuddy_api::OTA_FAILED, 0, "Could not start update");
    this->send_json_(request, 500, action_error("OTA-Task konnte nicht erstellt werden"));
    return;
  }
  if (xSemaphoreTake(result->done, pdMS_TO_TICKS(180000)) != pdTRUE) {
    // The worker still owns result; leave it alone rather than freeing it
    // under a running download.
    ota_report_(this->api_, bambuddy_api::OTA_FAILED, 0, "Update timed out");
    this->send_json_(request, 504, action_error("Zeit\u00fcberschreitung beim Update"));
    return;
  }
  if (result->reboot) {
    this->reboot_pending_ = true;
    this->reboot_at_ms_ = millis() + 1500;
  }
  const int code = result->code;
  std::string body = std::move(result->body);
  vSemaphoreDelete(result->done);
  delete result;
  this->send_json_(request, code, body);
}

void SpoolBuddyWeb::setup() {
  // UI/display language: persisted in the stable "spoolbuddy" NVS namespace
  // (default German). Mirrored into the shared display language flag so the
  // LVGL UI follows the web UI language.
  {
    std::string stored_lang;
    nvs_handle_t h;
    if (nvs_open(NVS_WIFI_NS, NVS_READONLY, &h) == ESP_OK) {
      nvs_read_string_(h, NVS_LANGUAGE, stored_lang);
      nvs_close(h);
    }
    stored_lang = normalize_language_(stored_lang);
    this->language_ = (stored_lang == "en") ? "en" : "de";
    bambuddy_api::BambuddyAPIComponent::set_language_english(this->language_ == "en");
    ESP_LOGI(TAG, "Language: %s", this->language_.c_str());
  }

  // Runtime timezone: NVS value overrides the compile-time default baked into
  // the SNTP component, so the Web UI can change it without a rebuild.
  this->timezone_name_ = this->default_timezone_.empty() ? "Europe/Berlin" : this->default_timezone_;
  {
    std::string stored_tz;
    nvs_handle_t h;
    if (nvs_open(NVS_WIFI_NS, NVS_READONLY, &h) == ESP_OK) {
      if (nvs_read_string_(h, NVS_TIMEZONE, stored_tz) && !stored_tz.empty()) {
        this->timezone_name_ = stored_tz;
      }
      nvs_close(h);
    }
  }
  {
    const TimezoneOption *opt = find_timezone_option(this->timezone_name_);
    if (opt == nullptr) {
      this->timezone_name_ = "Europe/Berlin";
      opt = find_timezone_option(this->timezone_name_);
    }
    if (opt != nullptr && !apply_timezone_posix_(opt->posix)) {
      ESP_LOGW(TAG, "Could not apply timezone %s", this->timezone_name_.c_str());
    }
    ESP_LOGI(TAG, "Timezone: %s", this->timezone_name_.c_str());
  }

  sync_wifi_credentials_nvs_(true);
  this->base_ = web_server_base::global_web_server_base;
  if (this->base_ == nullptr) {
    ESP_LOGE(TAG, "web_server_base not available - web UI disabled");
    this->mark_failed();
    return;
  }
  this->request_sem_ = xSemaphoreCreateBinary();
  this->response_sem_ = xSemaphoreCreateBinary();
  if (this->request_sem_ == nullptr || this->response_sem_ == nullptr) {
    ESP_LOGE(TAG, "failed to create semaphores - web UI disabled");
    this->mark_failed();
    return;
  }
  // Start the shared HTTP server now (it normally only runs while the captive
  // portal is active) and register our handler first so the web UI is served
  // at "/" in both station and hotspot mode.
  this->base_->init();
  this->base_->add_handler_without_auth(this);
  auto *srv = this->base_->get_server();
  if (srv != nullptr && srv->get_server() == nullptr) {
    // httpd_start() can fail when called before lwIP is fully ready; retry once.
    srv->begin();
    ESP_LOGW(TAG, "HTTP server started on setup retry (httpd=%p)", srv->get_server());
  }
  ESP_LOGI(TAG, "SpoolBuddy web UI registered (build %s)", WEB_BUILD_ID);
}

void SpoolBuddyWeb::dump_config() { ESP_LOGCONFIG(TAG, "SpoolBuddy Web UI: build %s", WEB_BUILD_ID); }

void SpoolBuddyWeb::loop() {
  this->process_pending_();
  if (static_cast<uint32_t>(millis() - this->last_wifi_sync_ms_) >= 5000) {
    this->last_wifi_sync_ms_ = millis();
    sync_wifi_credentials_nvs_(false);
  }
  if (s_up_active && static_cast<uint32_t>(millis() - s_up_last_chunk_ms) > 15000) {
    ota_upload_fail(this->api_, "Upload aborted");
    ESP_LOGW(TAG, "OTA upload timed out waiting for data");
  }
  if (this->reboot_pending_ && static_cast<int32_t>(millis() - this->reboot_at_ms_) >= 0) {
    this->reboot_pending_ = false;
    ESP_LOGI(TAG, "Reboot requested via web UI");
    App.safe_reboot();
  }
}

// ── HTTP handler (runs in the httpd task) ───────────────────────────────────

bool SpoolBuddyWeb::canHandle(AsyncWebServerRequest *request) const {
  char url_buf[AsyncWebServerRequest::URL_BUF_SIZE];
  auto url = request->url_to(url_buf);
  std::string path(url.c_str(), url.size());

  if (request->method() == HTTP_OPTIONS) return path.rfind("/api/", 0) == 0;
  if (path.rfind("/api/", 0) == 0) return true;
  if (request->method() != HTTP_GET) return false;
  if (path == "/" || path == "/index.html" || path == "/favicon.png" || path == "/favicon.ico" ||
      path == "/i18n.js")
    return true;
  if (path.rfind("/assets/", 0) == 0) return true;
  return false;
}

void SpoolBuddyWeb::handleBody(AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t index, size_t total) {
  {
    char url_buf[AsyncWebServerRequest::URL_BUF_SIZE];
    auto url = request->url_to(url_buf);
    if (std::string(url.c_str(), url.size()) == "/api/ota/upload") {
      // Raw firmware stream (Content-Type: application/octet-stream) written
      // directly into the inactive OTA partition.
      if (index == 0) {
        s_up_ok = false;
        s_up_failed = false;
        s_up_error[0] = '\0';
        s_up_written = 0;
        s_up_total = total;
        s_up_pct = 0;
        s_up_last_chunk_ms = millis();
        ota_report_(this->api_, bambuddy_api::OTA_DOWNLOADING, 0, "Uploading firmware...");
        // Same as the GitHub path: mark the running image valid so a local
        // upload shortly after boot doesn't fail with ROLLBACK_INVALID_STATE.
        esp_ota_mark_app_valid_cancel_rollback();
        s_up_part = esp_ota_get_next_update_partition(nullptr);
        if (s_up_part == nullptr) {
          ota_upload_fail(this->api_, "Keine OTA-Partition gefunden");
          return;
        }
        esp_err_t e = esp_ota_begin(s_up_part, OTA_SIZE_UNKNOWN, &s_up_handle);
        if (e != ESP_OK) {
          ota_upload_fail(this->api_, esp_err_to_name(e));
          return;
        }
        s_up_active = true;
        ESP_LOGI(TAG, "OTA upload start (%u bytes)", (unsigned)total);
      }
      if (!s_up_active) return;
      esp_err_t e = esp_ota_write(s_up_handle, data, len);
      if (e != ESP_OK) {
        esp_ota_abort(s_up_handle);
        ota_upload_fail(this->api_, esp_err_to_name(e));
        return;
      }
      s_up_written += len;
      s_up_last_chunk_ms = millis();
      if (s_up_total > 0) {
        uint8_t pct = (uint8_t) std::min<size_t>(99, (s_up_written * 100) / s_up_total);
        if (pct != s_up_pct) {
          s_up_pct = pct;
          ota_report_(this->api_, bambuddy_api::OTA_DOWNLOADING, pct, "Uploading firmware...");
        }
      }
      if (index + len >= total) {
        s_up_active = false;
        e = esp_ota_end(s_up_handle);
        if (e == ESP_OK) {
          e = esp_ota_set_boot_partition(s_up_part);
          if (e == ESP_OK) {
            s_up_ok = true;
            s_up_pct = 100;
            ota_report_(this->api_, bambuddy_api::OTA_DONE, 100,
                        "Update installed. Rebooting...");
            ESP_LOGI(TAG, "OTA upload OK (%u bytes)", (unsigned)s_up_written);
          } else {
            ota_upload_fail(this->api_, esp_err_to_name(e));
          }
        } else {
          ota_upload_fail(this->api_, esp_err_to_name(e));
        }
      }
      return;
    }
  }
  if (index == 0) this->pending_body_.clear();
  if (this->pending_body_.size() + len > 8192) return;  // ignore oversized bodies
  this->pending_body_.append(reinterpret_cast<const char *>(data), len);
}

void SpoolBuddyWeb::send_json_(AsyncWebServerRequest *request, int code, const std::string &body) {
  auto *res = request->beginResponse(code, "application/json; charset=utf-8", body);
  if (res != nullptr) {
    res->addHeader("Access-Control-Allow-Origin", "*");
    res->addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res->addHeader("Access-Control-Allow-Headers", "Content-Type");
    res->addHeader("Cache-Control", "no-store");
    request->send(res);
  }
}

void SpoolBuddyWeb::serve_asset_(AsyncWebServerRequest *request, const std::string &path) {
  const WebAsset *asset = webAssetFind(path.c_str());
  if (asset == nullptr && (path == "/favicon.ico" || path == "/index.html")) asset = webAssetFind("/");
  if (asset == nullptr) {
    auto *res = request->beginResponse(404, "text/plain", "Not found");
    request->send(res);
    return;
  }
  auto *res = request->beginResponse(200, asset->content_type, asset->data, asset->length);
  if (res != nullptr) {
    res->addHeader("Content-Encoding", "gzip");
    res->addHeader("Vary", "Accept-Encoding");
    res->addHeader("Cache-Control", "no-cache");
    request->send(res);
  }
}

void SpoolBuddyWeb::handle_api_(AsyncWebServerRequest *request, const std::string &path,
                                const std::string &query, uint32_t timeout_ms) {
  if (this->request_sem_ == nullptr || this->response_sem_ == nullptr) {
    this->send_json_(request, 503, action_error("Web UI nicht bereit"));
    return;
  }
  this->pending_path_ = path;
  this->pending_query_ = query;
  // clear any stale response semaphore, then hand the request to the main loop
  xSemaphoreTake(this->response_sem_, 0);
  xSemaphoreGive(this->request_sem_);
  if (xSemaphoreTake(this->response_sem_, pdMS_TO_TICKS(timeout_ms)) != pdTRUE) {
    this->pending_path_.clear();
    this->pending_body_.clear();
    this->send_json_(request, 504, action_error("Zeitüberschreitung – Hauptschleife antwortet nicht"));
    return;
  }
  std::string body = std::move(this->response_body_);
  this->response_body_.clear();
  this->pending_path_.clear();
  this->pending_body_.clear();
  this->send_json_(request, this->response_code_, body);
}

void SpoolBuddyWeb::handleRequest(AsyncWebServerRequest *request) {
  char url_buf[AsyncWebServerRequest::URL_BUF_SIZE];
  auto url = request->url_to(url_buf);
  std::string path(url.c_str(), url.size());

  if (request->method() == HTTP_OPTIONS) {
    auto *res = request->beginResponse(204, "text/plain", "");
    if (res != nullptr) {
      res->addHeader("Access-Control-Allow-Origin", "*");
      res->addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res->addHeader("Access-Control-Allow-Headers", "Content-Type");
      request->send(res);
    }
    return;
  }
  if (path == "/api/ota/upload") {
    if (s_up_ok) {
      Obj o;
      o.boolean("ok", true);
      o.boolean("reboot", true);
      o.num("size", static_cast<long long>(s_up_written));
      this->send_json_(request, 200, o.done());
      this->reboot_pending_ = true;
      this->reboot_at_ms_ = millis() + 1500;
    } else {
      if (this->api_ != nullptr && !s_up_failed)
        this->api_->set_ota_status(bambuddy_api::OTA_FAILED, s_up_pct,
                                   "No firmware file received");
      this->send_json_(request, 400,
                       action_error(s_up_error[0] ? s_up_error : "Keine Firmware-Datei empfangen."));
    }
    return;
  }
  if (path == "/api/ota/check") {
    if (request->method() != HTTP_GET) {
      this->send_json_(request, 404, action_error("Unbekannter API-Endpunkt"));
      return;
    }
    // DNS/TLS needs the main loop's 16 KB stack; the httpd task has only
    // ~4.5 KB and overflowed/crashed on the GitHub release check.
    this->handle_api_(request, path, "", 30000);
    return;
  }
  if (path == "/api/ota/github") {
    if (request->method() != HTTP_POST) {
      this->send_json_(request, 404, action_error("Unbekannter API-Endpunkt"));
      return;
    }
    this->handle_ota_github_request_(request);
    return;
  }
  if (path.rfind("/api/", 0) == 0) {
    this->handle_api_(request, path, "");
    return;
  }
  this->serve_asset_(request, path);
}

// ── main-loop request processing ────────────────────────────────────────────

void SpoolBuddyWeb::process_pending_() {
  if (this->request_sem_ == nullptr) return;
  if (xSemaphoreTake(this->request_sem_, 0) != pdTRUE) return;

  this->response_body_.clear();
  this->response_code_ = 200;

  const std::string path = this->pending_path_;
  const std::string body = this->pending_body_;
  const char *uri = path.c_str();

  if (path == "/api/meta") {
    this->build_meta_json_(this->response_body_);
  } else if (path == "/api/config") {
    Obj o;
    o.boolean("ok", true);
    o.str("language", this->language_);
    const std::string net_hostname = this->api_ != nullptr ? this->api_->get_network_hostname() : std::string();
    o.cstr("hostname", net_hostname.empty() ? App.get_name().c_str() : net_hostname.c_str());
    o.str("timezone", this->timezone_name_);
    Obj display;
    display.str("language", this->language_);
    o.raw("display", display.done());
    Obj config;
    config.str("language", this->language_);
    o.raw("config", config.done());
    this->response_body_ = o.done();
  } else if (path == "/api/language") {
    std::string lang;
    if (body.empty()) {
      // GET without a body returns the current language.
      Obj o;
      o.boolean("ok", true);
      o.str("language", this->language_);
      this->response_body_ = o.done();
    } else if (json_get_string(body, "language", lang)) {
      std::string error;
      if (this->configure_language(lang, error)) {
        Obj o;
        o.boolean("ok", true);
        o.str("language", this->language_);
        o.str("display_language", this->language_);
        this->response_body_ = o.done();
      } else {
        this->response_code_ = 400;
        this->response_body_ = action_error(error.empty() ? "Ungültige Sprache." : error);
      }
    } else {
      this->response_code_ = 400;
      this->response_body_ = action_error("language fehlt");
    }
  } else if (path == "/api/status") {
    this->build_status_json_(this->response_body_);
  } else if (path == "/api/inventory") {
    this->build_inventory_json_(this->response_body_);
  } else if (path == "/api/ota/check") {
    this->handle_ota_check_();
  } else if (strncmp(uri, "/api/actions/", 13) == 0) {
    std::string error;
    if (this->handle_action_(path, body, error)) {
      this->response_body_ = action_ok(this->api_ ? this->api_->get_status() : "");
    } else {
      this->response_code_ = 400;
      this->response_body_ = action_error(error.empty() ? "Aktion fehlgeschlagen" : error);
    }
  } else {
    this->response_code_ = 404;
    this->response_body_ = action_error("Unbekannter API-Endpunkt");
  }

  xSemaphoreGive(this->response_sem_);
}

// ── JSON builders ───────────────────────────────────────────────────────────

static std::string filament_json(const bambuddy_api::FilamentInfo &f) {
  Obj o;
  o.str("tray_uuid", f.tray_uuid);
  o.str("material_type", f.material_type);
  o.str("color_hex", f.color_hex);
  o.dbl("min_temp", f.min_temp, 0);
  o.dbl("max_temp", f.max_temp, 0);
  o.str("tag_type", f.tag_type);
  o.str("tag_format", f.tag_format);
  o.num("sak", f.sak);
  o.str("spool_name", f.spool_name);
  o.num("spool_id", f.spool_id);
  o.str("brand", f.brand);
  o.str("subtype", f.subtype);
  o.str("color_name", f.color_name);
  o.dbl("label_weight_g", f.label_weight_g, 1);
  o.dbl("weight_used_g", f.weight_used_g, 1);
  o.dbl("core_weight_g", f.core_weight_g, 1);
  o.str("storage_location", f.storage_location);
  return o.done();
}

static std::string tag_filament_json(const bambuddy_api::TagFilamentInfo &t) {
  Obj o;
  o.boolean("valid", t.valid);
  o.str("format", t.format);
  o.str("brand", t.brand);
  o.str("material", t.material);
  o.str("detailed_type", t.detailed_type);
  o.str("subtype", t.subtype);
  o.str("variant_id", t.variant_id);
  o.str("material_id", t.material_id);
  o.str("color_hex", t.color_hex);
  o.str("color_name", t.color_name);
  o.num("spool_weight", t.spool_weight);
  o.num("core_weight", t.core_weight);
  o.dbl("diameter", t.diameter, 2);
  o.num("nozzle_temp_min", t.nozzle_temp_min);
  o.num("nozzle_temp_max", t.nozzle_temp_max);
  o.num("bed_temp", t.bed_temp);
  o.num("drying_temp", t.drying_temp);
  o.num("drying_time", t.drying_time);
  o.num("version", t.version);
  o.num("capacity", t.capacity);
  o.boolean("cc_copy", t.cc_copy);
  o.str("slicer_name", t.slicer_name);
  o.str("rgba", t.rgba);
  o.str("extra_colors", t.extra_colors);
  o.str("effect_type", t.effect_type);
  o.num("core_weight_catalog_id", t.core_weight_catalog_id);
  return o.done();
}

static std::string spool_summary_json(const bambuddy_api::SpoolSummary &s) {
  Obj o;
  o.num("id", s.id);
  o.str("material", s.material);
  o.str("brand", s.brand);
  o.str("color_hex", s.color_hex);
  return o.done();
}

static std::string inventory_spool_json(const bambuddy_api::InventorySpool &s) {
  Obj o;
  o.num("id", s.id);
  o.str("material", s.material);
  o.str("subtype", s.subtype);
  o.str("brand", s.brand);
  o.str("color_name", s.color_name);
  o.str("color_hex", s.color_hex);
  o.str("rgba", s.rgba);
  o.str("location", s.location);
  o.num("location_id", s.location_id);
  o.dbl("net_weight_g", s.net_weight_g, 1);
  o.dbl("weight_used_g", s.weight_used_g, 1);
  o.dbl("remaining_g", s.remaining_g, 1);
  o.dbl("core_weight_g", s.core_weight_g, 1);
  o.dbl("last_scale_weight_g", s.last_scale_weight_g, 1);
  o.dbl("cost_per_kg", s.cost_per_kg, 2);
  o.num("nozzle_temp_min", s.nozzle_temp_min);
  o.num("nozzle_temp_max", s.nozzle_temp_max);
  o.str("tag_uid", s.tag_uid);
  o.str("slicer_filament", s.slicer_filament);
  o.boolean("tagged", s.tagged);
  return o.done();
}

static std::string ams_tray_json(const bambuddy_api::AMSTray &t) {
  Obj o;
  o.num("slot", t.slot);
  o.boolean("present", t.present);
  o.str("material_type", t.material_type);
  o.str("color_hex", t.color_hex);
  o.num("nozzle_temp_min", t.nozzle_temp_min);
  o.num("nozzle_temp_max", t.nozzle_temp_max);
  o.num("spool_id", t.spool_id);
  o.dbl("label_weight_g", t.label_weight_g, 1);
  o.dbl("remaining_g", t.remaining_g, 1);
  o.num("remain_pct", t.remain_pct);
  o.str("brand", t.brand);
  o.str("subtype", t.subtype);
  o.str("color_name", t.color_name);
  return o.done();
}

static std::string ams_unit_json(const bambuddy_api::AMSUnit &u, bool dual_nozzle) {
  std::vector<std::string> trays;
  trays.reserve(u.trays.size());
  for (const auto &t : u.trays) trays.push_back(ams_tray_json(t));
  Obj o;
  o.num("id", u.id);
  o.str("name", u.name);
  o.str("custom_name", u.custom_name);
  o.str("display_name", bambuddy_api::unit_display_name(u, dual_nozzle));
  o.dbl("temp", u.temp, 1);
  o.num("humidity", u.humidity);
  o.num("nozzle", u.nozzle);
  o.boolean("is_ht", u.is_ht);
  o.boolean("is_vt", u.is_vt);
  o.boolean("drying", u.drying);
  o.raw("trays", arr(trays));
  return o.done();
}

void SpoolBuddyWeb::build_meta_json_(std::string &out) {
  bool connected = false, ap_active = false;
  int rssi = -127;
  std::string ssid;
  std::string ip, ap_ip;
  if (wifi::global_wifi_component != nullptr) {
    connected = wifi::global_wifi_component->is_connected();
    ap_active = wifi::global_wifi_component->is_ap_active();
    char ssid_buf[wifi::SSID_BUFFER_SIZE] = {0};
    wifi::global_wifi_component->wifi_ssid_to(ssid_buf);
    ssid.assign(ssid_buf);
    rssi = wifi::global_wifi_component->wifi_rssi();
  }
  ip = netif_ip("WIFI_STA_DEF");
  ap_ip = netif_ip("WIFI_AP_DEF");

  const std::string net_hostname = this->api_ != nullptr ? this->api_->get_network_hostname() : std::string();
  const char *hostname = net_hostname.empty() ? App.get_name().c_str() : net_hostname.c_str();
  Obj o;
  o.cstr("name", hostname);
  o.cstr("hostname", hostname);
  o.cstr("firmware", bambuddy_api::FIRMWARE_VERSION);
#ifdef ESPHOME_PROJECT_VERSION
  o.cstr("project_version", ESPHOME_PROJECT_VERSION);
#else
  o.str("project_version", "");
#endif
  o.cstr("esphome_version", ESPHOME_VERSION);
  o.str("build", std::string(__DATE__) + " " + __TIME__);
  o.str("chip", chip_name());
  o.str("mac", get_mac_address_pretty());
  o.num("uptime_s", static_cast<long long>(millis() / 1000ULL));
  o.num("heap_free", static_cast<long long>(heap_caps_get_free_size(MALLOC_CAP_INTERNAL)));
  o.num("heap_total", static_cast<long long>(heap_caps_get_total_size(MALLOC_CAP_INTERNAL)));
  o.num("psram_free", static_cast<long long>(heap_caps_get_free_size(MALLOC_CAP_SPIRAM)));
  o.num("psram_total", static_cast<long long>(heap_caps_get_total_size(MALLOC_CAP_SPIRAM)));
  o.boolean("wifi_connected", connected);
  o.boolean("ap_active", ap_active);
  o.str("wifi_ssid", ssid);
  o.num("wifi_rssi", rssi);
  o.str("ip", ip);
  o.str("ap_ip", ap_ip);
  o.cstr("web_build", WEB_BUILD_ID);
  o.cstr("language", this->language_.c_str());
  o.boolean("has_scale", this->api_ != nullptr && this->api_->has_scale());
  o.boolean("has_nfc", this->api_ != nullptr && this->api_->has_nfc());
  o.boolean("has_speaker", this->api_ != nullptr && this->api_->has_speaker());
  out = o.done();
}

void SpoolBuddyWeb::build_status_json_(std::string &out) {
  if (this->api_ == nullptr) {
    out = action_error("BambuddyAPI nicht verfügbar");
    return;
  }
  auto s = this->api_->snapshot();
  bool backend_ok = false, printer_ok = false, nfc_ok = false, scale_ok = false;
  this->api_->get_health(backend_ok, printer_ok, nfc_ok, scale_ok);

  std::string meta;
  this->build_meta_json_(meta);

  // printers
  std::vector<std::string> printers;
  printers.reserve(s.printers.size());
  for (const auto &p : s.printers) {
    Obj po;
    po.str("id", p.id);
    po.str("name", p.name);
    po.boolean("online", p.online);
    po.str("serial_number", p.serial_number);
    po.str("ip_address", p.ip_address);
    po.str("model", p.model);
    printers.push_back(po.done());
  }

  // User-requested WiFi scan (display Settings > WiFi / web test API)
  std::vector<std::string> wifi_nets;
  wifi_nets.reserve(s.wifi_scan_results.size());
  for (const auto &n : s.wifi_scan_results) {
    Obj no;
    no.str("ssid", n.ssid);
    no.num("rssi", n.rssi);
    no.boolean("secure", n.secure);
    wifi_nets.push_back(no.done());
  }
  Obj wifi_scan;
  wifi_scan.boolean("running", s.wifi_scan_running);
  wifi_scan.boolean("done", s.wifi_scan_done);
  wifi_scan.str("message", s.wifi_scan_message);
  wifi_scan.num("generation", s.wifi_scan_generation);
  wifi_scan.raw("networks", arr(wifi_nets));

  // AMS units
  std::vector<std::string> units;
  units.reserve(s.ams_units.size());
  for (const auto &u : s.ams_units) units.push_back(ams_unit_json(u, s.dual_nozzle));

  // storage locations
  std::vector<std::string> locations;
  locations.reserve(s.storage_locations.size());
  for (const auto &l : s.storage_locations) {
    Obj lo;
    lo.num("id", l.id);
    lo.str("name", l.name);
    lo.str("path", l.path);
    lo.str("identifier", l.identifier);
    lo.num("spool_count", l.spool_count);
    lo.raw("wled_config", location_wled_json(l.wled_config));
    locations.push_back(lo.done());
  }

  // plugs
  std::vector<std::string> plugs;
  plugs.reserve(s.plugs.size());
  for (const auto &p : s.plugs) {
    Obj po;
    po.num("id", p.id);
    po.str("name", p.name);
    po.boolean("on", p.on);
    plugs.push_back(po.done());
  }

  // health
  Obj health;
  health.boolean("backend", backend_ok);
  health.boolean("printer", printer_ok);
  health.boolean("nfc", nfc_ok);
  health.boolean("scale", scale_ok);

  // weight
  Obj weight;
  weight.dbl("grams", s.weight_grams, 1);
  weight.boolean("stable", s.weight_stable);
  weight.boolean("ok", s.scale_ok);
  weight.boolean("has_scale", this->api_->has_scale());

  // printer telemetry
  Obj printer;
  printer.boolean("connected", s.printer_connected);
  printer.boolean("error", s.printer_error);
  printer.dbl("nozzle_temp", s.nozzle_temp, 1);
  printer.dbl("nozzle_target", s.nozzle_target, 1);
  printer.dbl("bed_temp", s.bed_temp, 1);
  printer.dbl("bed_target", s.bed_target, 1);
  printer.dbl("print_progress", s.print_progress, 1);
  printer.num("remaining_time_min", s.remaining_time_min);
  printer.num("layer_num", s.layer_num);
  printer.num("total_layers", s.total_layers);
  printer.str("print_state", s.print_state);
  printer.str("print_stage", s.print_stage);
  printer.str("print_job", s.print_job);
  printer.boolean("dual_nozzle", s.dual_nozzle);
  printer.num("tray_now", s.tray_now);

  // tag write
  Obj tag_write;
  tag_write.cstr("stage", tag_write_stage_name(s.tag_write_stage));
  tag_write.num("spool_id", s.tag_write_spool_id);
  tag_write.str("message", s.tag_write_message);
  tag_write.boolean("on_scale", s.tag_write_on_scale);
  tag_write.boolean("erase", s.tag_write_erase);
  tag_write.num("deadline_ms", s.tag_write_deadline_ms);

  // firmware update shown on the display
  Obj ota;
  ota.num("phase", s.ota_phase);
  ota.num("progress", s.ota_progress);
  ota.str("message", s.ota_message);

  // spool lookup
  Obj lookup;
  lookup.num("spool_id", s.spool_lookup.spool_id);
  lookup.cstr("state", lookup_state_name(s.spool_lookup.state));
  lookup.str("material", s.spool_lookup.material);
  lookup.str("subtype", s.spool_lookup.subtype);
  lookup.str("brand", s.spool_lookup.brand);
  lookup.str("color_name", s.spool_lookup.color_name);
  lookup.str("color_hex", s.spool_lookup.color_hex);

  Obj root;
  root.raw("meta", meta);
  root.cstr("backend_state", backend_state_name(s.backend_state));
  root.str("status_message", s.status_message);
  root.raw("health", health.done());
  root.raw("weight", weight.done());
  root.boolean("nfc_state_present", s.nfc_state == bambuddy_api::NFCTagState::PRESENT);
  root.str("last_tag_uid", s.last_tag_uid);
  root.boolean("spool_selected", s.spool_selected);
  root.boolean("nfc_ok", s.nfc_ok);
  root.boolean("scale_ok", s.scale_ok);
  root.raw("current_filament", filament_json(s.current_filament));
  root.raw("tag_filament", tag_filament_json(s.tag_filament));
  root.cstr("tag_state", tag_state_name(s.tag_state));
  root.boolean("tag_writable", s.tag_writable);
  root.raw("tag_write", tag_write.done());
  root.raw("ota", ota.done());
  root.raw("spool_lookup", lookup.done());
  root.num("nfc_scan_generation", s.nfc_scan_generation);
  root.num("unlinked_tag_expiry_ms", s.unlinked_tag_expiry_ms);
  root.num("spool_assign_expiry_ms", s.spool_assign_expiry_ms);
  root.boolean("assign_success", s.assign_success);
  root.str("assign_slot_desc", s.assign_slot_desc);
  root.str("assign_warn", s.assign_warn);
  root.str("assign_note", s.assign_note);
  root.str("assign_note_short", s.assign_note_short);
  root.boolean("assign_note_loading", s.assign_note_loading);
  root.boolean("awaiting_plate_clear", s.awaiting_plate_clear);
  root.boolean("propose_archive", s.propose_archive);
  root.num("selected_printer_idx", s.selected_printer_idx);
  root.str("selected_printer_id", s.selected_printer_id);
  root.boolean("printer_connected", s.printer_connected);
  root.boolean("printer_error", s.printer_error);
  root.raw("printers", arr(printers));
  root.raw("wifi_scan", wifi_scan.done());
  root.str("backend_url", this->api_->get_backend_url());
  root.boolean("backend_api_key_set", !this->api_->get_api_key().empty());
  root.raw("wled_config", wled_config_json(s.wled_config));
  root.raw("wled_test", wled_test_json(s.wled_test));
  {
    Obj lp;
#ifdef USE_LABEL_PRINTER
    auto *p = label_printer::global_label_printer;
    if (p != nullptr) {
      lp.boolean("present", true);
      lp.str("name", p->selected_printer_name());
      lp.boolean("host_configurable", p->host_configurable());
      lp.str("host", p->label_host());
      lp.boolean("media_configurable", p->media_configurable());
      lp.num("media", p->label_media_mm());
      lp.str("template", p->label_template());
      lp.num("roll_length_mm", p->label_roll_length_mm());
      lp.str("fields", p->label_fields());
      lp.boolean("busy", p->busy());
    } else {
      lp.boolean("present", false);
    }
#else
    lp.boolean("present", false);
#endif
    root.raw("label_printer", lp.done());
  }
  root.str("timezone", this->timezone_name_);
  root.raw("printer", printer.done());
  root.raw("ams_units", arr(units));
  root.raw("storage_locations", arr(locations));
  root.boolean("storage_locations_loading", s.storage_locations_loading);
  root.num("location_link_pending_id", s.location_link_pending_id);
  root.str("location_link_conflict_msg", s.location_link_conflict_msg);
  root.boolean("location_wled_saving", s.location_wled_saving);
  root.str("location_wled_error", s.location_wled_error);
  root.num("location_wled_generation", s.location_wled_generation);
  root.raw("plugs", arr(plugs));
  root.num("power_plug_id", s.power_plug_id);
  root.num("inventory_count", static_cast<long long>(s.inventory_spools.size()));
  root.num("now_ms", static_cast<long long>(millis()));
  out = root.done();
}

void SpoolBuddyWeb::build_inventory_json_(std::string &out) {
  if (this->api_ == nullptr) {
    out = action_error("BambuddyAPI nicht verfügbar");
    return;
  }
  auto s = this->api_->snapshot();

  std::vector<std::string> spools;
  spools.reserve(s.inventory_spools.size());
  for (const auto &sp : s.inventory_spools) spools.push_back(inventory_spool_json(sp));

  std::vector<std::string> recent;
  recent.reserve(s.recent_spools.size());
  for (const auto &sp : s.recent_spools) recent.push_back(spool_summary_json(sp));

  Obj o;
  o.raw("inventory_spools", arr(spools));
  o.num("inventory_count", static_cast<long long>(s.inventory_spools.size()));
  o.boolean("inventory_spools_loading", s.inventory_spools_loading);
  o.num("inventory_spools_generation", s.inventory_spools_generation);
  o.raw("recent_spools", arr(recent));
  o.boolean("recent_spools_loading", s.recent_spools_loading);
  o.num("recent_spools_generation", s.recent_spools_generation);
  o.num("created_spool_id", s.created_spool_id);
  out = o.done();
}

// ── Actions (main loop) ─────────────────────────────────────────────────────

bool SpoolBuddyWeb::configure_timezone(const std::string &raw, std::string &error) {
  std::string tz = raw;
  size_t a = 0, b = tz.size();
  while (a < b && (tz[a] == ' ' || tz[a] == '\t' || tz[a] == '\r' || tz[a] == '\n')) a++;
  while (b > a && (tz[b - 1] == ' ' || tz[b - 1] == '\t' || tz[b - 1] == '\r' || tz[b - 1] == '\n')) b--;
  tz = tz.substr(a, b - a);
  if (tz.empty()) {
    error = "Bitte eine Zeitzone angeben.";
    return false;
  }
  const TimezoneOption *opt = find_timezone_option(tz);
  if (opt == nullptr) {
    error = "Unbekannte Zeitzone.";
    return false;
  }
  if (!apply_timezone_posix_(opt->posix)) {
    error = "Zeitzone konnte nicht angewendet werden.";
    return false;
  }
  nvs_handle_t h;
  if (nvs_open(NVS_WIFI_NS, NVS_READWRITE, &h) == ESP_OK) {
    if (nvs_set_str(h, NVS_TIMEZONE, tz.c_str()) == ESP_OK) nvs_commit(h);
    nvs_close(h);
  }
  this->timezone_name_ = tz;
  ESP_LOGI(TAG, "Timezone set to %s", tz.c_str());
  return true;
}

bool SpoolBuddyWeb::configure_language(const std::string &raw, std::string &error) {
  std::string lang = normalize_language_(raw);
  if (lang != "de" && lang != "en") {
    error = "Sprache muss 'de' oder 'en' sein.";
    return false;
  }
  this->language_ = lang;
  bambuddy_api::BambuddyAPIComponent::set_language_english(lang == "en");
  nvs_handle_t h;
  if (nvs_open(NVS_WIFI_NS, NVS_READWRITE, &h) == ESP_OK) {
    if (nvs_set_str(h, NVS_LANGUAGE, lang.c_str()) == ESP_OK) nvs_commit(h);
    nvs_close(h);
  }
  ESP_LOGI(TAG, "Language set to %s", lang.c_str());
  return true;
}

bool SpoolBuddyWeb::handle_action_(const std::string &path, const std::string &body, std::string &error) {
  if (path == "/api/actions/language") {
    std::string lang;
    if (!json_get_string(body, "language", lang)) {
      error = "language fehlt";
      return false;
    }
    return this->configure_language(lang, error);
  }
  if (this->api_ == nullptr) {
    error = "BambuddyAPI nicht verfügbar";
    return false;
  }
  if (path == "/api/actions/tare") {
    this->api_->request_tare();
    return true;
  }
  if (path == "/api/actions/calibrate") {
    double ref = 0;
    if (!json_get_number(body, "reference_weight_g", ref) || ref <= 0) {
      error = "Bitte ein Referenzgewicht > 0 g angeben.";
      return false;
    }
    this->api_->request_calibration(static_cast<float>(ref));
    return true;
  }
  if (path == "/api/actions/refresh") {
    this->api_->request_inventory_spools();
    this->api_->request_recent_spools();
    this->api_->request_storage_locations();
    this->api_->request_power_plug();
    return true;
  }
  if (path == "/api/actions/select-printer") {
    std::string id;
    if (json_get_string(body, "printer_id", id) && !id.empty()) {
      this->api_->select_printer_by_id(id);
      return true;
    }
    double idx = 0;
    if (json_get_number(body, "index", idx) && idx >= 0) {
      this->api_->set_selected_printer(static_cast<int>(idx));
      return true;
    }
    error = "printer_id fehlt";
    return false;
  }
  if (path == "/api/actions/wifi-scan") {
    this->api_->request_wifi_scan();
    return true;
  }
  if (path == "/api/actions/backend-config") {
    std::string url, api_key;
    if (!json_get_string(body, "backend_url", url) || url.empty()) {
      error = "Bitte eine Bambuddy-URL angeben.";
      return false;
    }
    json_get_string(body, "api_key", api_key);
    auto trim = [](std::string &v) {
      size_t a = 0, b = v.size();
      while (a < b && (v[a] == ' ' || v[a] == '\t' || v[a] == '\r' || v[a] == '\n')) a++;
      while (b > a && (v[b - 1] == ' ' || v[b - 1] == '\t' || v[b - 1] == '\r' || v[b - 1] == '\n')) b--;
      v = v.substr(a, b - a);
    };
    trim(url);
    trim(api_key);
    if (!this->api_->configure_backend(url, api_key, error)) return false;
    return true;
  }
  if (path == "/api/actions/dismiss-spool") {
    this->api_->dismiss_spool();
    return true;
  }
  if (path == "/api/actions/create-from-tag") {
    this->api_->create_spool_from_tag();
    return true;
  }
  if (path == "/api/actions/lookup-spool") {
    double id = 0;
    if (!json_get_number(body, "spool_id", id)) {
      error = "spool_id fehlt";
      return false;
    }
    this->api_->lookup_spool(static_cast<int>(id));
    return true;
  }
  if (path == "/api/actions/link-tag") {
    double id = 0;
    if (!json_get_number(body, "spool_id", id) || id <= 0) {
      error = "Bitte eine Spulen-ID angeben.";
      return false;
    }
    this->api_->link_tag_to_spool(static_cast<int>(id));
    return true;
  }
  if (path == "/api/actions/unlink-tag") {
    bool erase = false;
    json_get_bool(body, "erase", erase);
    if (erase) this->api_->unlink_and_erase_current_tag();
    else this->api_->unlink_current_tag();
    return true;
  }
  if (path == "/api/actions/tag-write") {
    double id = 0;
    if (json_get_number(body, "spool_id", id) && id > 0) this->api_->request_tag_write_for(static_cast<int>(id));
    else this->api_->request_tag_write();
    return true;
  }
  if (path == "/api/actions/tag-write-cancel") {
    this->api_->cancel_tag_write();
    return true;
  }
  if (path == "/api/actions/tag-write-dismiss") {
    this->api_->dismiss_tag_write();
    return true;
  }
  if (path == "/api/actions/create-spool") {
    std::string material, subtype, brand, color_name, color_hex;
    double label_weight = 1000;
    json_get_string(body, "material", material);
    json_get_string(body, "subtype", subtype);
    json_get_string(body, "brand", brand);
    json_get_string(body, "color_name", color_name);
    json_get_string(body, "color_hex", color_hex);
    json_get_number(body, "label_weight", label_weight);
    if (material.empty()) {
      error = "Bitte ein Material angeben (z. B. PLA).";
      return false;
    }
    if (!color_hex.empty() && color_hex[0] == '#') color_hex.erase(0, 1);
    if (label_weight <= 0) label_weight = 1000;
    this->api_->create_spool(material, subtype, brand, color_name, color_hex, static_cast<float>(label_weight));
    return true;
  }
  if (path == "/api/actions/assign-slot") {
    double spool_id = 0, ams_id = -1, tray_slot = -1;
    if (!json_get_number(body, "spool_id", spool_id) || spool_id <= 0 ||
        !json_get_number(body, "ams_id", ams_id) || ams_id < 0 ||
        !json_get_number(body, "tray_slot", tray_slot) || tray_slot < 0) {
      error = "spool_id, ams_id und tray_slot angeben.";
      return false;
    }
    this->api_->assign_spool_to_slot(static_cast<int>(spool_id), static_cast<int>(ams_id), static_cast<int>(tray_slot));
    return true;
  }
  if (path == "/api/actions/clear-slot") {
    double ams_id = -1, tray_slot = -1;
    if (!json_get_number(body, "ams_id", ams_id) || !json_get_number(body, "tray_slot", tray_slot)) {
      error = "ams_id und tray_slot angeben.";
      return false;
    }
    this->api_->clear_slot_assignment(static_cast<int>(ams_id), static_cast<int>(tray_slot));
    return true;
  }
  if (path == "/api/actions/record-weight") {
    double spool_id = 0, grams = 0;
    if (!json_get_number(body, "spool_id", spool_id) || spool_id <= 0) {
      error = "Bitte eine Spulen-ID angeben.";
      return false;
    }
    if (!json_get_number(body, "grams", grams) || grams <= 0) {
      auto s = this->api_->snapshot();
      if (!s.scale_ok || s.weight_grams <= 0) {
        error = "Keine gültige Waagenmessung vorhanden.";
        return false;
      }
      grams = s.weight_grams;
    }
    this->api_->record_scale_weight(static_cast<int>(spool_id), static_cast<float>(grams));
    return true;
  }
  if (path == "/api/actions/archive-spool") {
    double spool_id = 0;
    if (!json_get_number(body, "spool_id", spool_id) || spool_id <= 0) {
      error = "Bitte eine Spulen-ID angeben.";
      return false;
    }
    this->api_->archive_spool(static_cast<int>(spool_id));
    return true;
  }
  if (path == "/api/actions/dismiss-archive") {
    this->api_->dismiss_archive_proposal();
    return true;
  }
  if (path == "/api/actions/untag-spool") {
    double spool_id = 0;
    if (!json_get_number(body, "spool_id", spool_id) || spool_id <= 0) {
      error = "Bitte eine Spulen-ID angeben.";
      return false;
    }
    this->api_->untag_spool(static_cast<int>(spool_id));
    return true;
  }
  if (path == "/api/actions/toggle-plug") {
    double plug_id = 0;
    if (!json_get_number(body, "plug_id", plug_id) || plug_id <= 0) {
      error = "plug_id fehlt";
      return false;
    }
    this->api_->toggle_plug(static_cast<int>(plug_id));
    return true;
  }
  if (path == "/api/actions/begin-link-location") {
    double location_id = 0;
    if (!json_get_number(body, "location_id", location_id) || location_id <= 0) {
      error = "location_id fehlt";
      return false;
    }
    this->api_->begin_link_location_tag(static_cast<int>(location_id));
    return true;
  }
  if (path == "/api/actions/cancel-link-location") {
    this->api_->cancel_link_location_tag();
    return true;
  }
  if (path == "/api/actions/unlink-location") {
    double location_id = 0;
    if (!json_get_number(body, "location_id", location_id) || location_id <= 0) {
      error = "location_id fehlt";
      return false;
    }
    this->api_->unlink_location_tag(static_cast<int>(location_id));
    return true;
  }
  if (path == "/api/actions/confirm-plate-clear") {
    this->api_->confirm_plate_cleared();
    return true;
  }
  if (path == "/api/actions/dismiss-plate-clear") {
    this->api_->dismiss_plate_clear_popup();
    return true;
  }
  if (path == "/api/actions/wled-search") {
    JsonDocument doc;
    DeserializationError jerr = deserializeJson(doc, body.c_str());
    if (jerr || !doc.is<JsonObject>()) {
      error = "Ungueltiger Such-JSON.";
      return false;
    }
    if (!doc["spools"].is<JsonArray>()) {
      error = "spools muss eine Liste sein.";
      return false;
    }
    JsonArray spools_json = doc["spools"].as<JsonArray>();
    std::vector<bambuddy_api::WledSpoolRef> refs;
    for (JsonVariant v : spools_json) {
      if (refs.size() >= 10000) break;
      JsonObject o = v.as<JsonObject>();
      if (o.isNull()) {
        error = "Ungueltiger Spuleneintrag.";
        return false;
      }
      if (!o["id"].is<int>()) {
        error = "spools.id muss eine Ganzzahl sein.";
        return false;
      }
      bambuddy_api::WledSpoolRef ref;
      ref.id = o["id"].as<int>();
      if (o["location_id"].is<int>()) {
        ref.location_id = o["location_id"].as<int>();
      }
      if (o["rgba"].is<const char *>()) {
        ref.rgba = o["rgba"].as<const char *>();
      }
      refs.push_back(std::move(ref));
    }
    this->api_->forward_search_to_wled(refs);
    return true;
  }
  if (path == "/api/actions/locations-load") {
    this->api_->request_storage_locations();
    return true;
  }
  if (path == "/api/actions/location-wled") {
    JsonDocument doc;
    DeserializationError jerr = deserializeJson(doc, body.c_str());
    if (jerr || !doc.is<JsonObject>()) {
      error = "Ungueltiger Konfigurations-JSON.";
      return false;
    }
    JsonObject root = doc.as<JsonObject>();
    double location_id = 0;
    if (!root["location_id"].is<int>() || root["location_id"].as<int>() <= 0) {
      error = "location_id fehlt.";
      return false;
    }
    location_id = root["location_id"].as<int>();
    if (!root.containsKey("wled_config")) {
      error = "wled_config fehlt.";
      return false;
    }
    JsonDocument req;
    JsonObject req_root = req.to<JsonObject>();
    if (root["wled_config"].isNull()) {
      req_root["wled_config"] = nullptr;
    } else if (root["wled_config"].is<JsonObject>()) {
      JsonObject wc = root["wled_config"].as<JsonObject>();
      std::string url;
      if (!wc["url"].is<const char *>()) {
        error = "Bitte eine WLED-URL angeben.";
        return false;
      }
      url = wc["url"].as<const char *>();
      if (url.empty() || url.size() > 500 ||
          !(url.rfind("http://", 0) == 0 || url.rfind("https://", 0) == 0)) {
        error = "WLED-URL muss mit http:// oder https:// beginnen (max. 500 Zeichen).";
        return false;
      }
      if (!wc["segment"].is<int>() || !wc["first_led"].is<int>() || !wc["led_count"].is<int>()) {
        error = "Segment, erster LED und LED-Anzahl muessen Zahlen sein.";
        return false;
      }
      int segment = wc["segment"].as<int>();
      int first_led = wc["first_led"].as<int>();
      int led_count = wc["led_count"].as<int>();
      if (segment < 0 || segment > 31) {
        error = "Segment muss zwischen 0 und 31 liegen.";
        return false;
      }
      if (first_led < 0 || first_led > 1199 || led_count < 1 || led_count > 1200 ||
          first_led + led_count > 1200) {
        error = "LED-Bereich ungueltig (erster LED 0-1199, Anzahl 1-1200, Summe max. 1200).";
        return false;
      }
      std::string clean_url = url;
      while (clean_url.size() > 1 && clean_url.back() == '/') clean_url.pop_back();
      JsonObject out = req_root["wled_config"].to<JsonObject>();
      out["url"] = clean_url.c_str();
      out["segment"] = segment;
      out["first_led"] = first_led;
      out["led_count"] = led_count;
    } else {
      error = "wled_config muss ein Objekt oder null sein.";
      return false;
    }
    std::string payload;
    serializeJson(req, payload);
    this->api_->update_location_wled(static_cast<int>(location_id), payload);
    return true;
  }
  if (path == "/api/actions/wled-config-load") {
    this->api_->request_wled_config();
    return true;
  }
  if (path == "/api/actions/wled-config") {
    JsonDocument doc;
    DeserializationError jerr = deserializeJson(doc, body.c_str());
    if (jerr || !doc.is<JsonObject>()) {
      error = "Ungueltiger Konfigurations-JSON.";
      return false;
    }
    JsonObject root = doc.as<JsonObject>();
    bambuddy_api::WledSpoolSearchConfig cfg;
    if (root["enabled"].is<bool>()) cfg.enabled = root["enabled"].as<bool>();
    if (root["brightness"].is<int>()) cfg.brightness = root["brightness"].as<int>();
    if (root["color"].is<const char *>()) cfg.color = root["color"].as<const char *>();
    if (root["spool_color"].is<bool>()) cfg.spool_color = root["spool_color"].as<bool>();
    this->api_->save_wled_config(cfg);
    return true;
  }
  if (path == "/api/actions/wled-test-connection") {
    std::string url;
    if (!json_get_string(body, "url", url) || url.empty()) {
      error = "Bitte eine WLED-URL angeben.";
      return false;
    }
    this->api_->test_wled_connection(url);
    return true;
  }
#ifdef USE_LABEL_PRINTER
  if (path == "/api/actions/print-label") {
    auto *lp = label_printer::global_label_printer;
    if (lp == nullptr) {
      error = "Kein Labelprinter konfiguriert.";
      return false;
    }
    double spool_id = 0;
    if (!json_get_number(body, "spool_id", spool_id) || spool_id <= 0) {
      error = "spool_id fehlt";
      return false;
    }
    if (lp->busy()) {
      error = "Der Labelprinter druckt gerade.";
      return false;
    }
    if (!lp->print_spool(static_cast<int>(spool_id))) {
      error = "Etikettendruck konnte nicht gestartet werden.";
      return false;
    }
    return true;
  }
  if (path == "/api/actions/label-printer-config") {
    auto *lp = label_printer::global_label_printer;
    if (lp == nullptr) {
      error = "Kein Labelprinter konfiguriert.";
      return false;
    }
    JsonDocument doc;
    DeserializationError jerr = deserializeJson(doc, body.c_str());
    if (jerr || !doc.is<JsonObject>()) {
      error = "Ungueltiger Konfigurations-JSON.";
      return false;
    }
    JsonObject root = doc.as<JsonObject>();
    const bool set_host = !root["host"].isNull();
    const bool set_media = !root["media"].isNull();
    const bool set_template = !root["template"].isNull();
    const bool set_fields = !root["fields"].isNull();
    const bool set_roll_length = !root["roll_length"].isNull();
    if (!set_host && !set_media && !set_template && !set_fields && !set_roll_length) {
      error = "Keine Labelprinter-Einstellungen angegeben.";
      return false;
    }
    if (set_host && !root["host"].is<const char *>()) {
      error = "host muss ein Text sein.";
      return false;
    }
    if (set_media && !root["media"].is<int>()) {
      error = "media muss eine Ganzzahl sein.";
      return false;
    }
    if (set_template && !root["template"].is<const char *>()) {
      error = "template muss ein Text sein.";
      return false;
    }
    if (set_roll_length && !root["roll_length"].is<int>()) {
      error = "roll_length muss eine Ganzzahl sein.";
      return false;
    }
    std::string fields;
    if (set_fields) {
      if (root["fields"].is<const char *>()) {
        fields = root["fields"].as<const char *>();
      } else if (root["fields"].is<JsonArray>()) {
        for (JsonVariant v : root["fields"].as<JsonArray>()) {
          if (!v.is<const char *>()) {
            error = "fields muss Texte enthalten.";
            return false;
          }
          if (!fields.empty()) fields += ',';
          fields += v.as<const char *>();
        }
      } else {
        error = "fields muss ein Text oder eine Liste sein.";
        return false;
      }
    }
    std::string msg;
    if (!lp->apply_runtime_settings(
            set_host, set_host ? root["host"].as<std::string>() : std::string(),
            set_media, set_media ? root["media"].as<int>() : 0,
            set_template, set_template ? root["template"].as<std::string>() : std::string(),
            set_fields, fields,
            set_roll_length, set_roll_length ? root["roll_length"].as<int>() : 0,
            msg)) {
      error = msg;
      return false;
    }
    return true;
  }
#endif
  if (path == "/api/actions/timezone") {
    std::string tz;
    if (!json_get_string(body, "timezone", tz)) {
      error = "Bitte eine Zeitzone angeben.";
      return false;
    }
    std::string msg;
    if (!this->configure_timezone(tz, msg)) {
      error = msg.empty() ? "Unbekannte Zeitzone." : msg;
      return false;
    }
    return true;
  }
  if (path == "/api/actions/hostname") {
    std::string hostname;
    if (!json_get_string(body, "hostname", hostname)) {
      error = "Bitte einen Hostnamen angeben.";
      return false;
    }
    return this->api_->configure_network_hostname(hostname, error);
  }
  if (path == "/api/actions/wifi") {
    std::string ssid, password;
    if (!json_get_string(body, "ssid", ssid) || ssid.empty()) {
      error = "Bitte einen WLAN-Namen angeben.";
      return false;
    }
    json_get_string(body, "password", password);
    if (ssid.size() > 32) {
      error = "Der WLAN-Name darf maximal 32 Zeichen lang sein.";
      return false;
    }
    if (password.size() > 64) {
      error = "Das WLAN-Passwort ist zu lang.";
      return false;
    }
    if (wifi::global_wifi_component == nullptr) {
      error = "WLAN-Komponente nicht verfügbar.";
      return false;
    }
    wifi::global_wifi_component->save_wifi_sta(ssid.c_str(), password.c_str());
    wifi_credentials_save_nvs_(ssid, password);
    return true;
  }
  if (path == "/api/actions/reboot" || path == "/api/system/reboot") {
    this->reboot_pending_ = true;
    this->reboot_at_ms_ = millis() + 700;
    return true;
  }
  error = "Unbekannte Aktion";
  return false;
}

}  // namespace spoolbuddy_web
}  // namespace esphome
