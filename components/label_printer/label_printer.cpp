#include "label_printer.h"

#include "esphome/core/hal.h"
#include "esphome/core/log.h"

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <cstring>

namespace esphome::label_printer {

static const char *const TAG = "label_printer";

LabelPrinter *global_label_printer = nullptr;  // NOLINT

static const uint32_t FETCH_TIMEOUT_MS = 15000;
static const uint32_t CONNECT_TIMEOUT_MS = 20000;  // from the start of the print
static const uint32_t DONE_TIMEOUT_MS = 15000;
// Sending: a base plus 1 ms a byte, several times what Bluetooth needs (about
// 3 KB/s), so a stalled link ends the print instead of keeping it busy.
static const uint32_t SEND_TIMEOUT_BASE_MS = 10000;
static const uint32_t RESULT_SHOWN_MS = 6000;
static const size_t DECODE_SLICE = 1024;  // PNG bytes fed per loop

static std::string trim_copy(const std::string &s) {
  size_t a = 0, b = s.size();
  while (a < b && std::isspace(static_cast<unsigned char>(s[a]))) a++;
  while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) b--;
  return s.substr(a, b - a);
}

static const char *const kLabelTemplates[] = {
    "roll", "box_40x30", "box_62x29", "ams_holder_74x33",
    "ams_holder_75x55", "dymo_11352", "dymo_99012"};

static bool valid_label_template(const std::string &t) {
  for (const char *name : kLabelTemplates) {
    if (t == name) return true;
  }
  return false;
}

static bool normalize_label_fields(const std::string &input, std::string &out) {
  static const char *const kAllowed[] = {
      "brand", "material", "hex", "name", "location", "material_number",
      "temps", "weight", "note", "added", "qr", "spool_id"};
  out.clear();
  std::vector<std::string> seen;
  size_t start = 0;
  while (start <= input.size()) {
    size_t comma = input.find(',', start);
    if (comma == std::string::npos) comma = input.size();
    std::string item = trim_copy(input.substr(start, comma - start));
    if (!item.empty()) {
      bool ok = false;
      for (const char *allowed : kAllowed) {
        if (item == allowed) {
          ok = true;
          break;
        }
      }
      if (!ok) return false;
      for (const auto &prev : seen) {
        if (prev == item) return false;
      }
      seen.push_back(item);
      if (!out.empty()) out += ',';
      out += item;
    } else if (comma < input.size() || !input.empty()) {
      return false;
    }
    if (comma == input.size()) break;
    start = comma + 1;
  }
  return true;
}

static bool valid_host_name(const std::string &h) {
  if (h.empty() || h.size() > 127) return false;
  for (unsigned char c : h) {
    if (!(std::isalnum(c) || c == '.' || c == '-' || c == '_')) return false;
  }
  return true;
}

void LabelPrinter::add_printer(const std::string &name, LabelDriver *driver, LabelTransport *transport) {
  this->printers_.push_back({driver, transport, name});
}

void LabelPrinter::load_runtime_settings_() {
  RuntimeSettings saved{};
  if (!this->runtime_pref_.load(&saved) || saved.magic != RUNTIME_SETTINGS_MAGIC) return;
  saved.host[sizeof(saved.host) - 1] = '\0';
  saved.label_template[sizeof(saved.label_template) - 1] = '\0';
  saved.label_fields[sizeof(saved.label_fields) - 1] = '\0';
  std::string host = trim_copy(saved.host);
  if (!host.empty() && this->host_configurable() && valid_host_name(host)) {
    this->transport_->set_host_config(host);
  }
  if (saved.media_mm != 0 && this->media_configurable()) {
    this->driver_->set_media_mm(saved.media_mm);
  }
  std::string tmpl = saved.label_template;
  if (valid_label_template(tmpl)) this->template_ = tmpl;
  if (saved.roll_length_mm >= 20 && saved.roll_length_mm <= 200) {
    this->roll_length_mm_ = saved.roll_length_mm;
  }
  std::string fields;
  if (normalize_label_fields(trim_copy(saved.label_fields), fields)) this->fields_ = fields;
}

void LabelPrinter::save_runtime_settings_() {
  RuntimeSettings rs{};
  rs.magic = RUNTIME_SETTINGS_MAGIC;
  std::string host = this->label_host();
  std::string tmpl = this->template_;
  strncpy(rs.host, host.c_str(), sizeof(rs.host) - 1);
  strncpy(rs.label_template, tmpl.c_str(), sizeof(rs.label_template) - 1);
  strncpy(rs.label_fields, this->fields_.c_str(), sizeof(rs.label_fields) - 1);
  rs.roll_length_mm = (uint16_t) this->roll_length_mm_;
  rs.media_mm = this->media_configurable() ? this->driver_->media_mm() : 0;
  this->runtime_pref_.save(&rs);
  global_preferences->sync();
}

bool LabelPrinter::apply_runtime_settings(bool set_host, const std::string &host,
                                          bool set_media, int media_mm,
                                          bool set_template, const std::string &tmpl,
                                          bool set_fields, const std::string &fields,
                                          bool set_roll_length, int roll_length_mm,
                                          std::string &error) {
  if (this->busy()) {
    error = "Der Labelprinter druckt gerade.";
    return false;
  }
  std::string clean_host;
  if (set_host) {
    if (!this->host_configurable()) {
      error = "Dieser Labelprinter hat keine konfigurierbare Netzwerkadresse.";
      return false;
    }
    clean_host = trim_copy(host);
    if (!valid_host_name(clean_host)) {
      error = "Ungueltige IP-Adresse oder Hostname.";
      return false;
    }
  }
  if (set_media) {
    if (!this->media_configurable()) {
      error = "Dieser Labelprinter hat keine konfigurierbare Bandbreite.";
      return false;
    }
    if (media_mm < 0 || media_mm > 255) {
      error = "Nicht unterstuetzte Bandbreite.";
      return false;
    }
  }
  if (set_template && !valid_label_template(tmpl)) {
    error = "Unterstuetzte Vorlagen: roll, ams_holder_74x33, ams_holder_75x55, "
            "box_40x30, box_62x29, dymo_11352, dymo_99012.";
    return false;
  }
  std::string clean_fields;
  if (set_fields && !normalize_label_fields(fields, clean_fields)) {
    error = "Ungueltige Etikettfelder.";
    return false;
  }
  if (set_roll_length && (roll_length_mm < 20 || roll_length_mm > 200)) {
    error = "Etikettenlaenge muss zwischen 20 und 200 mm liegen.";
    return false;
  }
  if (set_host && !this->transport_->set_host_config(clean_host)) {
    error = "Netzwerkadresse konnte nicht gesetzt werden.";
    return false;
  }
  if (set_media && !this->driver_->set_media_mm((uint8_t) media_mm)) {
    error = "Nicht unterstuetzte Bandbreite (12, 29, 38, 50, 54, 62 mm).";
    return false;
  }
  if (set_template) this->template_ = tmpl;
  if (set_fields) this->fields_ = clean_fields;
  if (set_roll_length) this->roll_length_mm_ = roll_length_mm;
  if (set_host || set_media || set_template || set_fields || set_roll_length) {
    this->save_runtime_settings_();
  }
  error.clear();
  return true;
}

bool LabelPrinter::set_runtime_host(const std::string &host, std::string &error) {
  return this->apply_runtime_settings(true, host, false, 0, false, "", false, "", false, 0, error);
}

bool LabelPrinter::cycle_media(int delta) {
  if (!this->media_configurable()) return false;
  static const uint8_t kMedia[] = {12, 29, 38, 50, 54, 62};
  const int n = (int) (sizeof(kMedia) / sizeof(kMedia[0]));
  int cur = 0;
  for (int i = 0; i < n; i++) {
    if (kMedia[i] == this->driver_->media_mm()) {
      cur = i;
      break;
    }
  }
  int next = (cur + delta) % n;
  if (next < 0) next += n;
  std::string error;
  return this->apply_runtime_settings(false, "", true, kMedia[next], false, "", false, "", false, 0, error);
}

bool LabelPrinter::cycle_template(int delta) {
  const int n = (int) (sizeof(kLabelTemplates) / sizeof(kLabelTemplates[0]));
  int cur = 0;
  for (int i = 0; i < n; i++) {
    if (this->template_ == kLabelTemplates[i]) {
      cur = i;
      break;
    }
  }
  int next = (cur + delta) % n;
  if (next < 0) next += n;
  std::string error;
  return this->apply_runtime_settings(false, "", false, 0, true, kLabelTemplates[next], false, "", false, 0, error);
}

bool LabelPrinter::adjust_roll_length(int delta_mm) {
  int next = this->roll_length_mm_ + delta_mm;
  if (next < 20) next = 20;
  if (next > 200) next = 200;
  if (next == this->roll_length_mm_) return true;
  std::string error;
  return this->apply_runtime_settings(false, "", false, 0, false, "", false, "", true, next, error);
}

const char *LabelPrinter::printer_name(int index) const {
  if (index < 0 || index >= (int) this->printers_.size()) return "";
  return this->printers_[index].name.c_str();
}

void LabelPrinter::apply_selected_() {
  if (this->printers_.empty()) return;
  if (this->selected_ < 0 || this->selected_ >= (int) this->printers_.size()) this->selected_ = 0;
  const PrinterEntry &entry = this->printers_[this->selected_];
  this->driver_ = entry.driver;
  this->transport_ = entry.transport;
  if (this->transport_ != nullptr) {
    this->transport_->set_driver(this->driver_);
    this->transport_->set_reply_handler(this);
  }
}

bool LabelPrinter::select_printer(int index, bool persist) {
  if (this->busy() || index < 0 || index >= (int) this->printers_.size()) return false;
  if (this->selected_ != index) {
    this->selected_ = index;
    this->apply_selected_();
  }
  if (persist) {
    uint8_t value = (uint8_t) this->selected_;
    this->pref_.save(&value);
    global_preferences->sync();
  }
  return true;
}

void LabelPrinter::setup() {
  global_label_printer = this;
  // Single-printer packages wire driver_id/transport_id directly; turn that
  // into the one-entry list the picker and print job work from.
  if (this->printers_.empty() && this->driver_ != nullptr && this->transport_ != nullptr) {
    this->printers_.push_back({this->driver_, this->transport_, this->driver_->info().name});
  }
  for (auto &entry : this->printers_) {
    if (entry.name.empty() && entry.driver != nullptr && entry.driver->info().name != nullptr)
      entry.name = entry.driver->info().name;
  }
  if (this->api_ == nullptr || this->printers_.empty()) {
    ESP_LOGE(TAG, "Not wired to an API, driver and transport");
    this->mark_failed();
    return;
  }
  this->pref_ = global_preferences->make_preference<uint8_t>(fnv1_hash("label_printer_selected"));
  uint8_t saved = 0;
  if (this->pref_.load(&saved) && saved < this->printers_.size()) this->selected_ = saved;
  this->apply_selected_();
  this->runtime_pref_ =
      global_preferences->make_preference<RuntimeSettings>(fnv1_hash("label_printer_runtime"));
  this->load_runtime_settings_();
}

void LabelPrinter::dump_config() {
  const PrinterInfo &info = this->driver_->info();
  // "right" and "left" are offsets past any head, clamped to the wall.
  char offset[24];
  if (this->x_offset_ >= info.head_dots) {
    snprintf(offset, sizeof(offset), "right wall");
  } else if (this->x_offset_ <= -(int) info.head_dots) {
    snprintf(offset, sizeof(offset), "left wall");
  } else {
    snprintf(offset, sizeof(offset), "%d dots", this->x_offset_);
  }
  ESP_LOGCONFIG(TAG,
                "Label printer:\n"
                "  Model:    %s%s (%u dots at %u dpi)\n"
                "  Template: %s\n"
                "  Placed:   %s\n"
                "  Fields:   %s",
                info.name, this->printers_.size() > 1 ? " (selected at runtime)" : "", info.head_dots,
                info.dpi, this->template_.c_str(), offset,
                this->fields_.empty() ? "(Bambuddy's default)" : this->fields_.c_str());
  if (this->printers_.size() > 1) {
    ESP_LOGCONFIG(TAG, "  Printers: %u selectable, %d selected", (unsigned) this->printers_.size(),
                  this->selected_);
  }
}

bool LabelPrinter::print_spool(int spool_id) {
  if (this->busy() || spool_id <= 0 || this->is_failed()) return false;
  this->apply_selected_();
  if (this->driver_ == nullptr || this->transport_ == nullptr) return false;
  ESP_LOGI(TAG, "Printing the label of spool %d", spool_id);
  this->spool_id_ = spool_id;
  this->result_ = Result::NONE;
  this->png_.clear();
  this->raster_.clear();
  int roll_length = 0;
  std::string roll_tape;
  if (this->template_ == "roll") {
    roll_length = this->roll_length_mm_;
    if (this->driver_->media_mm() > 0) {
      roll_tape = std::to_string(this->driver_->media_mm());
    } else if (this->driver_->info().head_dots <= 320) {
      roll_tape = "38";
    } else {
      roll_tape = "62";
    }
  }
  this->api_->request_label_png(spool_id, this->template_, this->fields_, this->driver_->info().dpi,
                                roll_length, roll_tape);
  this->transport_->open();
  this->state_ = State::FETCH;
  this->state_ms_ = millis();
  return true;
}

const char *LabelPrinter::status_text(int spool_id) const {
  if (spool_id != this->spool_id_) return this->busy() ? "Printer busy" : "";
  switch (this->state_) {
    case State::FETCH:
    case State::DECODE:
      return "Preparing label";
    case State::CONNECT:
      return this->transport_->searching() ? "Looking for printer" : "Connecting to printer";
    case State::SEND:
    case State::WAIT_DONE:
      return "Printing";
    case State::IDLE:
      break;
  }
  if (this->result_ == Result::NONE || millis() - this->result_ms_ > RESULT_SHOWN_MS) return "";
  return result_button_text(this->result_);
}

void LabelPrinter::finish_(Result result) {
  if (result == Result::PRINTED || result == Result::SENT) {
    ESP_LOGI(TAG, "Spool %d: %s (%u bytes)", this->spool_id_, result_log_text(result),
             (unsigned) this->driver_->size());
  } else {
    ESP_LOGW(TAG, "Spool %d: %s", this->spool_id_, result_log_text(result));
  }
  this->driver_->end();
  this->rasterizer_.end();
  // Hand the buffers back; they're only needed while printing.
  std::string().swap(this->png_);
  this->raster_.clear();
  this->state_ = State::IDLE;
  this->result_ = result;
  this->result_ms_ = millis();
  this->transport_->close(result == Result::NOT_FOUND);
}

void LabelPrinter::on_reply(const uint8_t *data, size_t len) {
  if (this->state_ != State::SEND && this->state_ != State::WAIT_DONE) return;
  Result r = this->driver_->on_reply(data, len);
  if (r != Result::NONE) this->finish_(r);
}

void LabelPrinter::loop() {
  const uint32_t now = millis();
  switch (this->state_) {
    case State::IDLE:
      return;

    case State::FETCH: {
      auto got = this->api_->poll_label_png(this->png_);
      if (got == bambuddy_api::BambuddyAPIComponent::LABEL_READY) {
        const PrinterInfo &info = this->driver_->info();
        if (!this->rasterizer_.begin(&this->raster_, info.head_dots, info.max_rows, this->x_offset_)) {
          this->finish_(Result::BAD_LABEL);
          return;
        }
        this->png_pos_ = 0;
        this->state_ = State::DECODE;
      } else if (got == bambuddy_api::BambuddyAPIComponent::LABEL_FAILED) {
        this->finish_(Result::NO_LABEL);
      } else if (now - this->state_ms_ > FETCH_TIMEOUT_MS) {
        this->api_->cancel_label_png();
        this->finish_(Result::NO_LABEL);
      }
      return;
    }

    case State::DECODE: {
      // A slice per loop keeps the UI responsive while it decodes.
      size_t n = std::min(DECODE_SLICE, this->png_.size() - this->png_pos_);
      if (n > 0) {
        int eaten = this->rasterizer_.feed(reinterpret_cast<const uint8_t *>(this->png_.data()) + this->png_pos_, n);
        if (eaten <= 0) {
          ESP_LOGW(TAG, "PNG decode failed: %s", eaten < 0 ? this->rasterizer_.error() : "stalled");
          this->finish_(Result::BAD_LABEL);
          return;
        }
        this->png_pos_ += eaten;
        if (this->png_pos_ < this->png_.size()) return;
      }
      if (!this->rasterizer_.ok()) {
        this->finish_(Result::BAD_LABEL);
        return;
      }
      this->rasterizer_.end();
      std::string().swap(this->png_);
      if (!this->driver_->begin(this->raster_)) {
        this->finish_(Result::BAD_LABEL);
        return;
      }
      this->state_ = State::CONNECT;  // keeps the fetch's start time for its timeout
      return;
    }

    case State::CONNECT:
      if (this->transport_->ready()) {
        ESP_LOGD(TAG, "Connected, sending %u bytes", (unsigned) this->driver_->size());
        this->transport_->send();
        this->state_ = State::SEND;
        this->state_ms_ = now;
      } else if (now - this->state_ms_ > CONNECT_TIMEOUT_MS) {
        this->finish_(Result::NOT_FOUND);
      }
      return;

    case State::SEND:
      switch (this->transport_->send_state()) {
        case LabelTransport::SendState::DONE:
          ESP_LOGD(TAG, "All %u bytes sent, waiting for the printer", (unsigned) this->driver_->size());
          if (!this->driver_->info().confirms || !this->transport_->has_replies()) {
            this->finish_(Result::SENT);
            return;
          }
          this->state_ = State::WAIT_DONE;
          this->state_ms_ = now;
          return;
        case LabelTransport::SendState::FAILED:
          this->finish_(Result::WRITE_FAILED);
          return;
        case LabelTransport::SendState::LOST:
          this->finish_(Result::LOST);
          return;
        default:
          if (now - this->state_ms_ > SEND_TIMEOUT_BASE_MS + this->driver_->size()) {
            ESP_LOGW(TAG, "Sending stalled");
            this->finish_(Result::WRITE_FAILED);
          }
          return;
      }

    case State::WAIT_DONE:
      // Disconnecting right after the last bytes can be the printer's way of
      // saying it's done.
      if (!this->transport_->ready() || now - this->state_ms_ > DONE_TIMEOUT_MS) this->finish_(Result::SENT);
      return;
  }
}

}  // namespace esphome::label_printer
