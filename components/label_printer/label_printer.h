#pragma once

#include "esphome/core/component.h"
#include "esphome/core/preferences.h"
#include "esphome/components/bambuddy_api/bambuddy_api.h"

#include "driver.h"
#include "png_raster.h"
#include "transport.h"

#include <cstring>
#include <string>
#include <vector>

#ifdef USE_LVGL
#include <lvgl.h>
#endif

namespace esphome::label_printer {

// Prints one spool label at a time, on whatever printer the driver and
// transport describe:
//   1. Bambuddy draws the label as a PNG (fetched on bambuddy_api's HTTP
//      task); the transport connects in parallel.
//   2. The PNG is decoded a slice per loop into a 1-bit raster the width of
//      the print row, placed by the x offset.
//   3. The transport sends the driver's bytes; the driver reads the
//      printer's replies for "printed" or an error.
// Everything runs on the main loop. The UI talks only to this class.
class LabelPrinter : public Component, public ReplyHandler {
 public:
  void setup() override;
  void loop() override;
  void dump_config() override;
  float get_setup_priority() const override { return setup_priority::AFTER_BLUETOOTH; }

  void set_api(bambuddy_api::BambuddyAPIComponent *api) { this->api_ = api; }
  void set_driver(LabelDriver *driver) { this->driver_ = driver; }
  void set_transport(LabelTransport *transport) { this->transport_ = transport; }
  void set_label_template(const std::string &tmpl) { this->template_ = tmpl; }
  void set_roll_length(int mm) { this->roll_length_mm_ = mm; }
  void set_label_fields(const std::string &fields) { this->fields_ = fields; }
  void set_x_offset(int dots) { this->x_offset_ = dots; }

  // Runtime settings (web UI), persisted in flash and overriding the YAML
  // defaults after the next boot. Empty/unset fields keep the defaults.
  bool host_configurable() const {
    return this->transport_ != nullptr && this->transport_->host_configurable();
  }
  bool media_configurable() const {
    return this->driver_ != nullptr && this->driver_->media_configurable();
  }
  std::string label_host() const {
    return this->transport_ != nullptr ? this->transport_->host() : std::string();
  }
  uint8_t label_media_mm() const {
    return this->driver_ != nullptr ? this->driver_->media_mm() : 0;
  }
  const std::string &label_template() const { return this->template_; }
  int label_roll_length_mm() const { return this->roll_length_mm_; }
  const std::string &label_fields() const { return this->fields_; }
  // Applies the supplied values atomically (validation first), saves them to
  // flash, and is refused while a print runs. False with `error` set when a
  // value is invalid or unsupported by the selected printer.
  bool apply_runtime_settings(bool set_host, const std::string &host,
                              bool set_media, int media_mm,
                              bool set_template, const std::string &tmpl,
                              bool set_fields, const std::string &fields,
                              bool set_roll_length, int roll_length_mm,
                              std::string &error);
  // Convenience wrappers for the on-device Settings page.
  bool set_runtime_host(const std::string &host, std::string &error);
  bool cycle_media(int delta);
  bool cycle_template(int delta);
  bool adjust_roll_length(int delta_mm);

  // Adds a printer the user can pick at runtime (see the printers: config
  // list). A name left empty uses the driver's model name.
  void add_printer(const std::string &name, LabelDriver *driver, LabelTransport *transport);
  int printer_count() const { return (int) this->printers_.size(); }
  int selected_printer() const { return this->selected_; }
  const char *printer_name(int index) const;
  const char *selected_printer_name() const { return this->printer_name(this->selected_); }
  // Switches the printer used for the next label. False while a print runs or
  // the index is out of range. The choice is kept in flash.
  bool select_printer(int index, bool persist = true);

  // Starts printing this spool's label. False while another print runs.
  bool print_spool(int spool_id);
  bool busy() const { return this->state_ != State::IDLE; }
  // A few words for this spool's Print button: how its print is going, or
  // how it ended (for a few seconds), or that another spool's label is
  // printing. Empty when there's nothing to say.
  const char *status_text(int spool_id) const;
  // The button's whole text: the status, or "Print Label".
  const char *button_text(int spool_id) const {
    const char *s = this->status_text(spool_id);
    return s[0] ? s : "Print Label";
  }

  void on_reply(const uint8_t *data, size_t len) override;

 protected:
  enum class State : uint8_t { IDLE, FETCH, DECODE, CONNECT, SEND, WAIT_DONE };

  struct PrinterEntry {
    LabelDriver *driver{nullptr};
    LabelTransport *transport{nullptr};
    std::string name;
  };

  struct RuntimeSettings {
    uint32_t magic{0};
    char host[128]{};
    char label_template[32]{};
    char label_fields[128]{};
    uint16_t roll_length_mm{30};
    uint8_t media_mm{0};
    uint8_t reserved{0};
  };
  static constexpr uint32_t RUNTIME_SETTINGS_MAGIC = 0x4C505235;  // "LPR5"

  void finish_(Result result);
  // Makes the selected entry's driver and transport the active ones.
  void apply_selected_();
  void load_runtime_settings_();
  void save_runtime_settings_();

  bambuddy_api::BambuddyAPIComponent *api_{nullptr};
  LabelDriver *driver_{nullptr};
  LabelTransport *transport_{nullptr};
  std::vector<PrinterEntry> printers_;
  int selected_{0};
  ESPPreferenceObject pref_;
  ESPPreferenceObject runtime_pref_;
  std::string template_{"roll"};
  int roll_length_mm_{30};
  std::string fields_;  // comma-separated; empty = Bambuddy's default
  int x_offset_{0};

  State state_{State::IDLE};
  Result result_{Result::NONE};
  uint32_t state_ms_{0};
  uint32_t result_ms_{0};
  int spool_id_{0};

  std::string png_;
  size_t png_pos_{0};
  PngRasterizer rasterizer_;
  LabelRaster raster_;
};

extern LabelPrinter *global_label_printer;  // NOLINT

#ifdef USE_LVGL
// The text for this spool's Print button when label shows something else,
// nullptr when it's already right. small: it's a status, longer than "Print
// Label", so the UI shows it in a smaller font.
inline const char *button_text_update(lv_obj_t *label, int spool_id, bool *small) {
  if (global_label_printer == nullptr) return nullptr;
  const char *status = global_label_printer->status_text(spool_id);
  const char *text = status[0] ? status : "Print Label";
  *small = status[0] != '\0';
  return strcmp(lv_label_get_text(label), text) == 0 ? nullptr : text;
}
#endif

}  // namespace esphome::label_printer
