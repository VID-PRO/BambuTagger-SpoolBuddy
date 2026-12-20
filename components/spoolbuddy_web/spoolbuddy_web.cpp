#include "spoolbuddy_web.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include <esp_chip_info.h>
#include <esp_heap_caps.h>
#include <esp_netif.h>
#include <esp_system.h>

#include "esphome/core/alloc_helpers.h"
#include "esphome/core/application.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"
#include "esphome/core/version.h"
#include "esphome/components/wifi/wifi_component.h"
#include "esphome/components/web_server_base/web_server_base.h"
#include "../bambuddy_api/bambuddy_api.h"
#include "web_assets.h"

namespace esphome {
namespace spoolbuddy_web {

static const char *const TAG = "spoolbuddy_web";

// ── tiny JSON helpers ───────────────────────────────────────────────────────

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

void SpoolBuddyWeb::setup() {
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
  static uint32_t diag_ms = 0;
  if (this->base_ != nullptr && millis() - diag_ms > 5000) {
    diag_ms = millis();
    auto *srv = this->base_->get_server();
    if (srv != nullptr && srv->get_server() == nullptr) {
      srv->begin();
      if (srv->get_server() == nullptr) {
        httpd_handle_t h = nullptr;
        httpd_config_t cfg = HTTPD_DEFAULT_CONFIG();
        esp_err_t err = httpd_start(&h, &cfg);
        ESP_LOGW(TAG, "raw httpd_start err=%d (%s) h=%p", (int)err, esp_err_to_name(err), h);
        if (h != nullptr) httpd_stop(h);
      } else {
        ESP_LOGW(TAG, "HTTP server retry in loop (httpd=%p)", srv->get_server());
      }
    }
  }
  this->process_pending_();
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
  if (path == "/" || path == "/index.html" || path == "/favicon.png" || path == "/favicon.ico") return true;
  if (path.rfind("/assets/", 0) == 0) return true;
  return false;
}

void SpoolBuddyWeb::handleBody(AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t index, size_t total) {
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

void SpoolBuddyWeb::handle_api_(AsyncWebServerRequest *request, const std::string &path, const std::string &query) {
  if (this->request_sem_ == nullptr || this->response_sem_ == nullptr) {
    this->send_json_(request, 503, action_error("Web UI nicht bereit"));
    return;
  }
  this->pending_path_ = path;
  this->pending_query_ = query;
  // clear any stale response semaphore, then hand the request to the main loop
  xSemaphoreTake(this->response_sem_, 0);
  xSemaphoreGive(this->request_sem_);
  if (xSemaphoreTake(this->response_sem_, pdMS_TO_TICKS(8000)) != pdTRUE) {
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
  } else if (path == "/api/status") {
    this->build_status_json_(this->response_body_);
  } else if (path == "/api/inventory") {
    this->build_inventory_json_(this->response_body_);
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

  Obj o;
  o.cstr("name", App.get_name().c_str());
  o.cstr("hostname", App.get_name().c_str());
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
    printers.push_back(po.done());
  }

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
    lo.str("identifier", l.identifier);
    lo.num("spool_count", l.spool_count);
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
  root.raw("printers", arr(printers));
  root.raw("printer", printer.done());
  root.raw("ams_units", arr(units));
  root.raw("storage_locations", arr(locations));
  root.boolean("storage_locations_loading", s.storage_locations_loading);
  root.num("location_link_pending_id", s.location_link_pending_id);
  root.str("location_link_conflict_msg", s.location_link_conflict_msg);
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

bool SpoolBuddyWeb::handle_action_(const std::string &path, const std::string &body, std::string &error) {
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
