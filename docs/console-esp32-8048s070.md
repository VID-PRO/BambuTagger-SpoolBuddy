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
800×480 screen automatically. The onboard MAX98357 I2S class-D amplifier
drives a speaker on connector **P6**, so the tag-scan and weight-stable chimes
play through it. NFC works through an external PN532 in **I2C mode** and the
built-in scale uses a NAU7802 load-cell ADC, both on a separate external I2C
bus (header **P2**, GPIO11/12). That bus moved off P4 (GPIO17/18) because
those pins are wired to the onboard amplifier.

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
| [Sunton ESP32-8048S070C](https://www.makerfabs.com/sunton-esp32-s3-7-inch-tn-display-with-touch.html) | ESP32-S3, 16 MB flash, 8 MB octal PSRAM, 7.0″ 800×480 ST7262/EK9716 RGB panel, GT911 capacitive touch, CH340C USB-UART, MAX98357 I2S amplifier and speaker connector P6. Display, touch, backlight, amplifier and USB-UART are all onboard. |
| Speaker | Small 4–8 Ω speaker on the onboard 2-pin speaker connector **P6** (+ / −). Optional — without it the console works normally, just silently. |
| PN532 NFC module | **I2C mode** (switch 1 ON, switch 2 OFF) — optional. Without it the console boots normally and just reports NFC as not OK. |
| NAU7802 load-cell ADC + load cell | On the external I2C bus (address 0x2A), shared with the PN532, like the Panda Touch. |
| USB-C cable | First flash and power through the onboard CH340C. |

The PN532 is optional: without it the console boots and works normally, it
just reports NFC as not OK to Bambuddy. To drop NFC entirely, remove the
`bambuddy_nfc:` block from the YAML (leave the NAU7802 and `ext_i2c` in place).

## Wiring the speaker, NFC reader and load cell

The onboard MAX98357 amplifier is wired to the 2-pin speaker connector
**P6** (+ / −) and uses **DIN = GPIO17, LRCLK = GPIO18, BCLK = GPIO0** on
V1.1 boards (V1.0 boards route BCLK to GPIO19, which shares the GT911 touch
SDA — see [known limitations](#known-limitations)). Connect a small speaker
to P6; the firmware plays its chimes through it and shows the Settings Sound
row and the quick-settings Sound tile.

Because GPIO17/18 drive the amplifier, the external I2C bus moved from P4 to
**header P2** (the unused microSD pins GPIO11/12). If you already wired the
PN532 and NAU7802 to P4, move **SDA to P2 IO11** and **SCL to P2 IO12**; keep
3.3 V and GND on P4/P5 (or P1). Leave the microSD slot empty and don't use
P4/P5 GPIO17/18 for I2C while the speaker is enabled.

The GT911 touch controller stays on its own I2C bus (**SDA = GPIO19,
SCL = GPIO20**, 400 kHz, onboard). The PN532 NFC reader and the NAU7802
load-cell ADC share a second, external I2C bus on **header P2**:

| Signal | Header P2 | GPIO | Notes |
|---|---|---|---|
| SDA | IO11 | GPIO11 | PN532 and NAU7802 (0x24 and 0x2A) |
| SCL | IO12 | GPIO12 | 100 kHz, 10 ms timeout because the PN532 stretches SCL |
| VCC | 3.3 V (P4/P5/P1) | — | PN532 VCC and NAU7802 VIN |
| GND | GND (P4/P5/P1) | — | PN532 and NAU7802 GND |

Wire the PN532 and the NAU7802 in parallel on SDA/SCL; their addresses differ:
PN532 **0x24**, NAU7802 **0x2A**. Set the PN532's mode DIP switches to I2C: on
the common red V3 module that is **switch 1 ON, switch 2 OFF**. Its pins, top
to bottom, are GND, VCC, SDA, SCL — check the silkscreen on your module. There
is no PN532 IRQ wire: the reader polls every `poll_interval` (300 ms) between
tags; within a single tag read it is polled every millisecond, which keeps the
multi-step Bambu read short.

The RGB display occupies most of the ESP32-S3's GPIOs. **P2** exposes GPIO13,
GPIO12, GPIO11 and the touch SDA on GPIO19 (GPIO11/12 carry the external I2C
bus); **P4/P5** expose GPIO18, GPIO17, 3.3 V and GND — GPIO17/18 feed the
onboard amplifier and speaker connector P6, while 3.3 V/GND can still power
the NFC reader and ADC. The microSD slot is not used by this firmware; its
pins are only repurposed as the external I2C bus.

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
| Speaker MAX98357 DIN / LRCLK / BCLK | GPIO17 / GPIO18 / GPIO0 (V1.1) or GPIO19 (V1.0, shares touch SDA) |
| Speaker connector | P6 (+ / −) |
| microSD CS / MOSI / SCK / MISO | GPIO10 / GPIO11 / GPIO12 / GPIO13 (unused; GPIO11/12 used as external I2C) |
| USB-UART CH340C | UART0 TX=GPIO43, RX=GPIO44 |
| Expansion headers | P2: GPIO13, GPIO12, GPIO11, GPIO19 · P4/P5: GPIO18, GPIO17, 3.3 V, GND · P6: Speaker (+ / −) |

Sources: [ESPHome mipi_rgb model definition](https://github.com/esphome/esphome/blob/dev/esphome/components/mipi_rgb/models/sunton.py),
[LCD Wizard board page](https://lcdwizard.com/boards/sunton-8048s070) and
[clackups/draftling Sunton notes](https://github.com/clackups/draftling/blob/main/docs/sunton-esp32-8048s0xx.md).

</details>

## Known limitations

- **Speaker BCLK depends on board revision.** V1.1 boards route the MAX98357
  bit clock to GPIO0 (the BOOT button pin — fine as an output, just don't hold
  BOOT low at reset); V1.0 boards route it to GPIO19, which is the GT911 touch
  SDA, so speaker and capacitive touch cannot both be used there. Set
  `speaker_bclk_pin` in the YAML if your board is V1.0 (default: `GPIO0`).
- **Speaker plays through P6 only.** The amplifier is onboard, but it needs a
  speaker wired to the 2-pin **P6** connector; without one the console is
  silent although the Sound controls are shown.
- **NFC/scale pins.** The external I2C bus is on **P2 GPIO11/12** (the unused
  microSD pins), not on P4: P4's GPIO17/18 drive the amplifier. Leave the
  microSD slot empty.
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
- **GPIO18 / GT911 INT.** GPIO18 is the amplifier LRCLK. On revisions that
  connect the GT911 INT net to GPIO18 (R17 soldered), leave the INT line
  unconnected: the touch driver polls, and INT must not share the I2S clock.
- **Limited free GPIOs.** P4/P5 GPIO17/18 drive the onboard amplifier and P6;
  P2 GPIO11/12 carry the external I2C bus (microSD unused); GPIO0 is the
  amplifier BCLK on V1.1; GPIO19 is touch SDA (and BCLK on V1.0). Plan
  peripherals accordingly.

## Setup & flashing

Wire the speaker to P6 and the PN532/NAU7802 to P2 as above (or skip them), then follow the
[setup & flashing guide](setup.md), using
`espoolbuddy_console_esp32-8048s070.yaml` wherever it says `<console file>`.

The first flash goes over the onboard CH340C USB-C port; after that, updates
work over WiFi/OTA with the same command.

---

<p align="center">
  <sub><a href="../README.md">← Back to README</a> · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
