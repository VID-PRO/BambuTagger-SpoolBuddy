#pragma once

#include "esphome/components/label_printer/driver.h"

#include <cstddef>
#include <cstdint>

namespace esphome::label_printer_clabel_ct221b {

// The Clabel CT221B protocol: TSPL setup + BITMAP + PRINT, streamed over the
// vendor's Bluetooth LE transparent-UART service. The printer takes 40x30 mm
// gap labels; at 8 dots/mm (203 dpi) that is a 320-dot head and 240 rows.
// The bitmap command carries 40 bytes per row (one byte per millimetre),
// MSB first, 1 = black.
//
// Status frames are 9 bytes: DD 00 01 81 00 01 <status> <check> DD (passive)
// or DD 00 05 83 00 01 <status> <battery> DD (active reply).
class Ct221bDriver : public label_printer::LabelDriver {
 public:
  enum Model : uint8_t { CT221B };
  void set_model(Model model) { this->model_ = model; }
  // TSPL BITMAP uses 0 = black / 1 = white; the core raster uses 1 = black.
  // invert_bitmap (default true) flips the bytes into TSPL polarity.
  void set_invert_bitmap(bool invert) { this->invert_bitmap_ = invert; }

  static constexpr uint16_t LABEL_WIDTH_MM = 40;
  static constexpr uint16_t LABEL_HEIGHT_MM = 30;
  static constexpr uint16_t DOTS_PER_MM = 8;
  static constexpr uint16_t HEAD_DOTS = LABEL_WIDTH_MM * DOTS_PER_MM;  // 320
  static constexpr uint16_t MAX_ROWS = LABEL_HEIGHT_MM * DOTS_PER_MM;  // 240
  static constexpr uint16_t ROW_BYTES = HEAD_DOTS / 8;                // 40

  const label_printer::PrinterInfo &info() const override;
  const label_printer::BleProfile *ble_profile() const override;

  bool begin(const label_printer::LabelRaster &raster) override;
  size_t next(uint8_t *buf, size_t max) override;
  size_t size() const override { return this->size_; }
  label_printer::Result on_reply(const uint8_t *data, size_t len) override;
  void end() override;

 protected:
  // PART_ prefix: the byte arrays in the .cpp are named SETUP,
  // BITMAP_HEADER and PRINT_SUFFIX; a bare enum name here would hide them.
  enum Part : uint8_t { PART_SETUP, PART_BITMAP_HEADER, PART_BITMAP_DATA, PART_PRINT_SUFFIX, PART_PARTS };
  const uint8_t *part_data_(uint8_t part) const;
  size_t part_size_(uint8_t part) const;
  size_t copy_bitmap_(uint8_t *buf, size_t max);
  label_printer::Result handle_status_(uint8_t code);

  Model model_{CT221B};
  bool invert_bitmap_{true};
  const label_printer::LabelRaster *raster_{nullptr};
  uint8_t part_{PART_PARTS};
  size_t part_pos_{0};
  size_t size_{0};
  bool sent_all_{false};  // next() handed out the last byte of the job

  // Status frame reassembly.
  uint8_t status_[9]{};
  uint8_t status_len_{0};
};

}  // namespace esphome::label_printer_clabel_ct221b
