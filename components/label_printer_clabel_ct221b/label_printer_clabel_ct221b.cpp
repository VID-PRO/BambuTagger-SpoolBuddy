#include "label_printer_clabel_ct221b.h"

#include "esphome/core/helpers.h"
#include "esphome/core/log.h"

#include <algorithm>
#include <cstring>
#include <initializer_list>

namespace esphome::label_printer_clabel_ct221b {

static const char *const TAG = "label_printer_ct221b";

using label_printer::Result;

// 203 dpi head, 40 mm across, 30 mm label. The BLE link is paced in 20-byte
// writes (BLE's default ATT payload) with a short gap, as the vendor app does.
static const label_printer::PrinterInfo CT221B_INFO = {
    "Clabel CT221B", 203, Ct221bDriver::HEAD_DOTS, Ct221bDriver::MAX_ROWS, 20, 15, true,
};

// The vendor's transparent-UART service. 8841 is the usual write
// characteristic; some boards expose ACA3 for writing/notify instead. 1E4D
// carries the status and battery notifications.
static const label_printer::BleProfile CT221B_BLE = {
    0,
    0,
    0,
    0,
    false,
    "49535343-FE7D-4AE5-8FA9-9FAFD205E455",
    "49535343-8841-43F4-A8D4-ECBE34729BB3",
    "49535343-1E4D-4BD9-BA61-23C647249616",
    "49535343-ACA3-481C-91EC-D85E28A60318",
    "49535343-ACA3-481C-91EC-D85E28A60318",
    "49535343-FE7D-4AE5-8FA9-9FAFD205E455",
    {"CT221B", "CLABEL", "LABEL"},
};

// Setup and bitmap frame from the observed CT221B capture: the 40x30 job has
// an extra blank line after SIZE, then GAP/DIRECTION/REFERENCE/DENSITY/OFFSET/
// SPEED/CLS. PRINT 1,1 is embedded at the end of the bitmap frame.
static const char SETUP[] =
    "SIZE 40 mm,30 mm\r\n\n"
    "GAP 2 mm,0 mm\r\n"
    "DIRECTION 0,0\r\n"
    "REFERENCE 0,0\r\n"
    "DENSITY 8\r\n"
    "OFFSET 0 mm\r\n"
    "SPEED 3\r\n"
    "CLS\r\n";
static const char BITMAP_HEADER[] = "BITMAP 0,0,40,240,1,";
static const char PRINT_SUFFIX[] = "\r\nPRINT 1,1\r\n";
static const size_t SETUP_LEN = sizeof(SETUP) - 1;
static const size_t BITMAP_HEADER_LEN = sizeof(BITMAP_HEADER) - 1;
static const size_t PRINT_SUFFIX_LEN = sizeof(PRINT_SUFFIX) - 1;
static const size_t BITMAP_BYTES = (size_t) Ct221bDriver::ROW_BYTES * Ct221bDriver::MAX_ROWS;

const label_printer::PrinterInfo &Ct221bDriver::info() const { return CT221B_INFO; }

const label_printer::BleProfile *Ct221bDriver::ble_profile() const { return &CT221B_BLE; }

bool Ct221bDriver::begin(const label_printer::LabelRaster &raster) {
  if (raster.row_bytes != ROW_BYTES || raster.height == 0 || raster.height > MAX_ROWS ||
      raster.bits.size() != (size_t) raster.row_bytes * raster.height)
    return false;
  this->raster_ = &raster;
  this->part_ = PART_SETUP;
  this->part_pos_ = 0;
  this->size_ = SETUP_LEN + BITMAP_HEADER_LEN + BITMAP_BYTES + PRINT_SUFFIX_LEN;
  this->sent_all_ = false;
  this->status_len_ = 0;
  return true;
}

const uint8_t *Ct221bDriver::part_data_(uint8_t part) const {
  switch (part) {
    case PART_SETUP:
      return reinterpret_cast<const uint8_t *>(SETUP);
    case PART_BITMAP_HEADER:
      return reinterpret_cast<const uint8_t *>(BITMAP_HEADER);
    case PART_PRINT_SUFFIX:
      return reinterpret_cast<const uint8_t *>(PRINT_SUFFIX);
    default:
      return nullptr;  // PART_BITMAP_DATA is copied from the raster row by row
  }
}

size_t Ct221bDriver::part_size_(uint8_t part) const {
  switch (part) {
    case PART_SETUP:
      return SETUP_LEN;
    case PART_BITMAP_HEADER:
      return BITMAP_HEADER_LEN;
    case PART_BITMAP_DATA:
      return BITMAP_BYTES;
    case PART_PRINT_SUFFIX:
      return PRINT_SUFFIX_LEN;
    default:
      return 0;
  }
}

size_t Ct221bDriver::copy_bitmap_(uint8_t *buf, size_t max) {
  // A label a row shorter than the 30 mm stock is padded with blank rows.
  const uint16_t rows = this->raster_ != nullptr ? this->raster_->height : 0;
  const uint8_t *bits = this->raster_ != nullptr ? this->raster_->bits.data() : nullptr;
  size_t n = 0;
  while (n < max && this->part_pos_ < BITMAP_BYTES) {
    const size_t row = this->part_pos_ / ROW_BYTES;
    const size_t col = this->part_pos_ % ROW_BYTES;
    const size_t take = std::min<size_t>({max - n, ROW_BYTES - col, BITMAP_BYTES - this->part_pos_});
    if (row < rows && bits != nullptr) {
      memcpy(buf + n, bits + row * ROW_BYTES + col, take);
    } else {
      memset(buf + n, 0, take);
    }
    // Core raster: 1 = black. TSPL BITMAP: 0 = black, 1 = white. Inverting
    // also turns blank padding rows (0x00) into all-white rows (0xFF).
    if (this->invert_bitmap_) {
      for (size_t i = 0; i < take; i++) buf[n + i] ^= 0xFF;
    }
    n += take;
    this->part_pos_ += take;
  }
  return n;
}

size_t Ct221bDriver::next(uint8_t *buf, size_t max) {
  if (this->part_ >= PART_PARTS) {
    // Everything was handed out on an earlier call; the transport is now
    // asking for the end of the job, so a "ready" status from here on means
    // the label is printed.
    this->sent_all_ = true;
    return 0;
  }
  size_t n = 0;
  while (n < max && this->part_ < PART_PARTS) {
    if (this->part_ == PART_BITMAP_DATA) {
      const size_t got = this->copy_bitmap_(buf + n, max - n);
      n += got;
      if (this->part_pos_ >= BITMAP_BYTES) {
        this->part_++;
        this->part_pos_ = 0;
      }
      continue;
    }
    const size_t part_size = this->part_size_(this->part_);
    const size_t left = part_size - this->part_pos_;
    const size_t take = std::min(max - n, left);
    if (take > 0) {
      memcpy(buf + n, this->part_data_(this->part_) + this->part_pos_, take);
    }
    n += take;
    this->part_pos_ += take;
    if (this->part_pos_ >= part_size) {
      this->part_++;
      this->part_pos_ = 0;
    }
  }
  return n;
}

Result Ct221bDriver::handle_status_(uint8_t code) {
  // The passive status frame reports:
  //   0x20 ready, 0x04 out of paper, 0x05 cover open, 0x01 error.
  // A ready status only means the job is finished once all bytes have been
  // handed to the transport; earlier ready frames are just the printer idling.
  switch (code) {
    case 0x20:
      return this->sent_all_ ? Result::PRINTED : Result::NONE;
    case 0x04:
      return Result::NO_PAPER;
    case 0x05:
      return Result::COVER_OPEN;
    case 0x01:
      return Result::PRINTER_ERROR;
    case 0x86:
      // Battery-only notification (0xDD 00 05 86 00 01 <battery> <check> 0xDD).
      return Result::NONE;
    default:
      ESP_LOGD(TAG, "Unknown status 0x%02X", code);
      return Result::NONE;
  }
}

Result Ct221bDriver::on_reply(const uint8_t *data, size_t len) {
  for (size_t i = 0; i < len; i++) {
    const uint8_t b = data[i];
    // Wait for the 0xDD frame start, then the fixed header bytes.
    if (this->status_len_ == 0) {
      if (b == 0xDD) this->status_[this->status_len_++] = b;
      continue;
    }
    if (this->status_len_ == 1 && b != 0x00) {
      this->status_len_ = b == 0xDD ? 1 : 0;
      continue;
    }
    if (this->status_len_ == 2 && b != 0x01 && b != 0x05) {
      this->status_len_ = b == 0xDD ? 1 : 0;
      if (this->status_len_ == 1) this->status_[0] = 0xDD;
      continue;
    }
    if (this->status_len_ == 3 && b != 0x81 && b != 0x83 && b != 0x86) {
      this->status_len_ = b == 0xDD ? 1 : 0;
      if (this->status_len_ == 1) this->status_[0] = 0xDD;
      continue;
    }
    if (this->status_len_ == 4 && b != 0x00) {
      this->status_len_ = b == 0xDD ? 1 : 0;
      if (this->status_len_ == 1) this->status_[0] = 0xDD;
      continue;
    }
    if (this->status_len_ == 5 && b != 0x01) {
      this->status_len_ = b == 0xDD ? 1 : 0;
      if (this->status_len_ == 1) this->status_[0] = 0xDD;
      continue;
    }
    this->status_[this->status_len_++] = b;
    if (this->status_len_ < sizeof(this->status_)) continue;
    this->status_len_ = 0;
    if (this->status_[8] != 0xDD) continue;
    // Battery notifications use 0x86 in byte 3; status is byte 6 otherwise.
    const uint8_t code = this->status_[3] == 0x86 ? 0x86 : this->status_[6];
    const Result result = this->handle_status_(code);
    if (result != Result::NONE) return result;
  }
  return Result::NONE;
}

void Ct221bDriver::end() {
  // The raster is the core's; it frees it after this.
  this->raster_ = nullptr;
  this->part_ = PART_PARTS;
  this->part_pos_ = 0;
  this->sent_all_ = false;
  this->status_len_ = 0;
}

}  // namespace esphome::label_printer_clabel_ct221b
