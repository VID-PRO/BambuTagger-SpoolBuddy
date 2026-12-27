<p align="center">
  <a href="../README.md"><img src="../Logo/klein.png" alt="BambuTagger" width="150"></a>
</p>

<p align="center">
  <a href="../README.md">← Back to README</a> · <a href="setup.md">Setup</a> · <a href="configuration.md">Configuration</a> · <a href="usage.md">Usage</a> · <a href="web-ui.md">Web UI</a> · <a href="troubleshooting.md">Troubleshooting</a>
</p>

---

# Console build: Sunton ESP32-8048S070

A ready-to-flash console build for the
**Sunton ESP32-8048S070C** — the 7.0″ 800×480 sibling of the
[ESP32-8048S043](console-esp32-8048s043.md): an ESP32-S3 board with a
capacitive GT911 touchscreen, 16 MB flash and 8 MB octal PSRAM.
Firmware: [`espoolbuddy_console_esp32-8048s070.yaml`](../espoolbuddy_console_esp32-8048s070.yaml).

It runs the same tabbed UI as the [WT32-SC01 Plus](console-wt32sc01.md),
[Panda Touch](console-pandatouch.md) and
[ESP32-8048S043](console-esp32-8048s043.md) builds; the layout adapts to the
800×480 screen automatically. NFC works through an external PN532 in **I2C
mode** and the built-in scale uses a NAU7802 load-cell ADC, both on a separate
external I2C bus (header P4, GPIO17/18, like on the Panda Touch and
ESP32-8048S043). The board has no speaker, so the chimes are skipped like on
the Panda Touch.

> **Check you have the right board.** The `C` suffix is the capacitive GT911
> variant this config targets. The `R` variant uses a resistive touch
> controller and is **not** supported. The similar `ESP32-8048S043` is the
> 4.3″ board — it has its own [build](console-esp32-8048s043.md) and a
> different display pinout (DE and VSYNC are swapped on the 7″ board). The
> common N16R8 version (16 MB flash, 8 MB octal PSRAM) is required — the RGB
> frame buffer lives in PSRAM.

## Bill of materials

| Part | Notes |
|---|---|
| [Sunton ESP32-8048S070C](https://www.makerfabs.com/sunton-esp32-s3-7-inch-tn-display-with-touch.html) | ESP32-S3, 16 MB flash, 8 MB octal PSRAM, 7.0″ 800×480 ST7262/EK9716 RGB panel, GT911 capacitive touch, CH340C USB-UART. Display, touch, backlight and USB-UART are all onboard. |
| PN532 NFC module | **I2C mode** (switch 1 ON, switch 2 OFF) — optional. Without it the console boots normally and just reports NFC as not OK. |
| NAU7802 load-cell ADC + load cell | On the external I2C bus (address 0x2A), shared with the PN532, like the Panda Touch. |
| USB-C cable | First flash and power through the onboard CH340C. |

The PN532 is optional: without it the console boots and works normally, it
just reports NFC as not OK to Bambuddy. To drop NFC entirely, remove the
`bambuddy_nfc:` block from the YAML (leave the NAU7802 and `ext_i2c` in place).

## Wiring the NFC reader and load cell

The GT911 touch controller stays on its own I2C bus (**SDA = GPIO19,
SCL = GPIO20**, 400 kHz, onboard). The PN532 NFC reader and the NAU7802
load-cell ADC share a second, external I2C bus on **header P4**:

| Signal | Header P4 | GPIO | Notes |
|---|---|---|---|
| SDA | IO17 | GPIO17 | PN532 and NAU7802 (0x24 and 0x2A) |
| SCL | IO18 | GPIO18 | 100 kHz, 10 ms timeout because the PN532 stretches SCL |
| VCC | 3.3V | — | PN532 VCC and NAU7802 VIN |
| GND | GND | — | PN532 and NAU7802 GND |

Wire the PN532 and the NAU7802 in parallel on SDA/SCL; their addresses differ:
PN532 **0x24**, NAU7802 **0x2A**. Set the PN532's mode DIP switches to I2C: on
the common red V3 module that is **switch 1 ON, switch 2 OFF**. Its pins, top
to bottom, are GND, VCC, SDA, SCL — check the silkscreen on your module. There
is no PN532 IRQ wire: the reader polls every `poll_interval` (300 ms) between
tags; within a single tag read it is polled every millisecond, which keeps the
multi-step Bambu read short.

The RGB display occupies most of the ESP32-S3's GPIOs. **P2** exposes GPIO13,
GPIO12, GPIO11 and the touch SDA on GPIO19; **P4** exposes GPIO18, GPIO17,
3.3 V and GND. The microSD slot is not used by this firmware.

<details>
<summary>Sunton ESP32-8048S070 internal pin map (reference only)</summary>

| Function | GPIO |
|---|---|
| Display RGB data — red R0–R4 | GPIO14, 21, 47, 48, 45 |
| Display RGB data — green G0–G5 | GPIO9, 46, 3, 8, 16, 1 |
| Display RGB data — blue B0–B4 | GPIO15, 7, 6, 5, 4 |
| Display DE / VSYNC / HSYNC / PCLK | GPIO41 / GPIO40 / GPIO39 / GPIO42 |
| Touch GT911 SDA / SCL / RST | GPIO19 / GPIO20 / GPIO38 |
| Backlight PWM | GPIO2 |
| microSD CS / MOSI / SCK / MISO | GPIO10 / GPIO11 / GPIO12 / GPIO13 |
| USB-UART CH340C | UART0 TX=GPIO43, RX=GPIO44 |
| Expansion headers | P2: GPIO13, GPIO12, GPIO11, GPIO19 · P4: GPIO18, GPIO17, 3.3 V, GND |

Sources: [ESPHome mipi_rgb model definition](https://github.com/esphome/esphome/blob/dev/esphome/components/mipi_rgb/models/sunton.py),
[LCD Wizard board page](https://lcdwizard.com/boards/sunton-8048s070) and
[clackups/draftling Sunton notes](https://github.com/clackups/draftling/blob/main/docs/sunton-esp32-8048s0xx.md).

</details>

## Known limitations

- **No speaker.** The tag-scan/weight-stable chimes are silently skipped — the
  Settings screen hides the Sound toggle automatically, and the quick-settings
  drawer drops its Sound tile for the same reason.
- **No touch IRQ line.** On the stock board the GT911 interrupt line is not
  connected, so the touchscreen driver polls every 50 ms. Touch works
  normally.
- **Dedicated display model.** Unlike the 4.3″ board, ESPHome's `mipi_rgb`
  component has a dedicated `ESP32-8048S070` model; the config uses it for
  the correct pins and timings (DE=GPIO41, VSYNC=GPIO40, 12.5 MHz). Don't
  copy the `ESP32-8048S043`/`ESP32-8048S050` display block — DE and VSYNC are
  swapped on the 7″ board. If a board revision shows inverted colours, add
  `invert_colors: true` to the `display:` block.
- **Native landscape touch.** The 7″ GT911 reports coordinates in the panel's
  800×480 landscape orientation, so no `swap_xy`/`mirror_y` transform is
  applied. If touch coordinates are rotated, add a `transform:` to the
  `touchscreen:` block.
- **GPIO18 / GT911 INT.** GPIO18 is the external I2C clock for the PN532 and
  NAU7802. If a board revision wires the GT911 INT to GPIO18, move the
  external bus to other free pins in the YAML (e.g. two of the former
  microSD pins GPIO11–13).
- **Limited free GPIOs.** P4 GPIO17/18 now carry the external I2C bus for the
  PN532 and NAU7802; P2 still exposes GPIO11–13, and GPIO19 is the touch SDA.
  Plan peripherals accordingly.

## Setup & flashing

Wire the PN532 and NAU7802 as above (or skip the PN532), then follow the
[setup & flashing guide](setup.md), using
`espoolbuddy_console_esp32-8048s070.yaml` wherever it says `<console file>`.

The first flash goes over the onboard CH340C USB-C port; after that, updates
work over WiFi/OTA with the same command.

---

<p align="center">
  <sub><a href="../README.md">← Back to README</a> · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
