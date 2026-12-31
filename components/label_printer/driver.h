#pragma once

#include "types.h"

namespace esphome::label_printer {

// What a printer model is, for the core and the transports.
struct PrinterInfo {
  const char *name;       // e.g. "Phomemo M220"
  uint16_t dpi;           // asked of Bambuddy, so the label prints dot for dot
  uint16_t head_dots;     // the print row, across the head
  uint16_t max_rows;      // the longest label it takes
  uint16_t max_write;     // bytes it takes in one write
  uint32_t write_gap_ms;  // pause between writes, for printers without flow control
  bool confirms;          // reports when a label has printed
};

// How a model shows up on Bluetooth: data, so a transport can connect to it
// and find it without knowing the model.
struct BleProfile {
  uint16_t service;      // GATT service with the characteristics below (or 0: use service_uuid)
  uint16_t write_char;   // takes the job's bytes (write without response); 0: use write_uuid
  uint16_t notify_char;  // the printer's replies; 0 for none (or use notify_uuid)
  // Finding the printer with no address configured: an advertisement with
  // this 16-bit service (0: never search), and, if set, manufacturer data
  // that is the device's own address.
  uint16_t advertised_service;
  bool address_in_manufacturer_data;

  // 128-bit alternatives (dashed UUID strings), for printers that use a
  // vendor GATT service instead of a 16-bit one. When a field is set it
  // takes precedence over its 16-bit counterpart above.
  const char *service_uuid{nullptr};
  const char *write_uuid{nullptr};
  const char *notify_uuid{nullptr};
  // Some printers expose two possible write/notify characteristics on the
  // same service; the transport tries these when the primary one is missing.
  const char *alt_write_uuid{nullptr};
  const char *alt_notify_uuid{nullptr};
  // Searching with no address configured can also match advertisements that
  // carry this 128-bit service or a device name containing one of the hints
  // below (case-insensitive substrings, terminated by a nullptr).
  const char *advertised_uuid{nullptr};
  const char *name_hints[3]{nullptr, nullptr, nullptr};
};

// A printer's protocol. One job at a time: begin() with the raster (which
// the core keeps until end()), then next() until it returns 0. Replies from
// the printer come to on_reply() while the job is out.
class LabelDriver {
 public:
  virtual ~LabelDriver() = default;
  virtual const PrinterInfo &info() const = 0;
  virtual const BleProfile *ble_profile() const { return nullptr; }

  // Runtime-configurable media width (continuous roll). Drivers without a
  // selectable roll keep the defaults.
  virtual bool media_configurable() const { return false; }
  virtual uint8_t media_mm() const { return 0; }
  virtual bool set_media_mm(uint8_t mm) { return false; }

  virtual bool begin(const LabelRaster &raster) = 0;
  // Copies up to max bytes of the job into buf; 0 once it's all out.
  virtual size_t next(uint8_t *buf, size_t max) = 0;
  // The whole job in bytes, for the log.
  virtual size_t size() const = 0;
  // NONE, or how the job ended (PRINTED, or what went wrong).
  virtual Result on_reply(const uint8_t *data, size_t len) = 0;
  virtual void end() = 0;
};

}  // namespace esphome::label_printer
