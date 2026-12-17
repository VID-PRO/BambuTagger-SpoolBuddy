← [Back to README](../README.md)

# Console build: Sunton ESP32-8048S043

A ready-to-flash console build for the
**[Sunton ESP32-8048S043C](https://wiki.makerfabs.com/Sunton_ESP32_S3_4.3_inch_800x400_IPS_with_Touch.html)**
— an inexpensive 4.3″ 800×480 ESP32-S3 board with capacitive GT911 touch,
16 MB flash and 8 MB octal PSRAM.
Firmware: [`espoolbuddy_console_esp32-8048s043.yaml`](../espoolbuddy_console_esp32-8048s043.yaml).

It runs the same tabbed UI as the [WT32-SC01 Plus](console-wt32sc01.md) and
[Panda Touch](console-pandatouch.md) builds; the layout adapts to the screen
size automatically. NFC works through an external PN532 in SPI mode. The
board has no speaker, so the chimes are skipped like on the Panda Touch.

> **Check you have the right board.** The `C` suffix is the capacitive GT911
> variant this config targets. The `R` variant uses a resistive XPT2046 touch
> controller and is **not** supported. The similarly named
> `ESP32-4827S043` is only 480×272 and is not covered either. The common
> N16R8 version (16 MB flash, 8 MB PSRAM) is required — the RGB frame buffer
> lives in PSRAM.

## Bill of materials

| Part | Notes |
|---|---|
| [Sunton ESP32-8048S043C](https://www.makerfabs.com/sunton-esp32-s3-4-3-inch-ips-with-touch.html) | ESP32-S3, 16 MB flash, 8 MB octal PSRAM, 4.3″ 800×480 ST7262 RGB panel, GT911 capacitive touch, CH340C USB-UART. Display, touch, backlight and USB-UART are all onboard. |
| PN532 NFC module | **SPI mode** — optional. Without it the console boots normally and just reports NFC as not OK. |
| 7 jumper wires | PN532 to headers P2 and P4. Keep them short, ~15 cm. |
| USB-C cable | First flash and power through the onboard CH340C. |

The PN532 is optional: without it the console boots and works normally, it
just reports NFC as not OK to Bambuddy. To drop NFC entirely, remove the
`bambuddy_nfc:` block and the `nfc_spi` SPI bus from the YAML.

## Wiring the NFC reader

The RGB display occupies most of the ESP32-S3's GPIOs. Two headers are left:
**P2** exposes the microSD slot's SPI signals (GPIO13, GPIO12, GPIO11 and the
touch SDA on GPIO19), and **P4** exposes GPIO18, GPIO17, 3.3 V and GND. This
firmware does not use the microSD card, so those SPI pins are free for the
PN532.

Set the PN532's mode DIP switches to SPI: on the common red V3 module that is
**switch 1 OFF, switch 2 ON** (printed as `SPI 0 1`). Its pins, top to bottom,
are GND, VCC, SCK, MISO, MOSI, SS, IRQ — check the silkscreen on your module.

| PN532 pin | Header | GPIO | Notes |
|---|---|---|---|
| GND | P4 GND | — | |
| VCC | P4 3.3V | — | |
| SCK | P2 SCLK | GPIO12 | SPI clock (shared with microSD, unused) |
| MISO | P2 MISO | GPIO13 | SPI MISO (shared with microSD, unused) |
| MOSI | P2 MOSI | GPIO11 | SPI MOSI (shared with microSD, unused) |
| SS (CS) | P4 IO17 | GPIO17 | Chip select |
| IRQ | P4 IO18 | GPIO18 | Open-drain; internal pull-up enabled |

The reader uses **IRQ mode**, so tag detection is instant. If you leave the
IRQ wire off, the firmware falls back to polling every `poll_interval`
(300 ms) — still works, just slightly slower. Within a single tag read the
reader is polled every millisecond, which keeps the multi-step Bambu read
short.

GPIO18 is also the GT911 interrupt net after the R17 hardware modification.
On a stock board that resistor is open, so the touch controller does not drive
the line and the pin is available as the PN532 IRQ input.

<details>
<summary>Sunton ESP32-8048S043 internal pin map (reference only)</summary>

| Function | GPIO |
|---|---|
| Display ST7262 data — red R0–R4 | GPIO45, 48, 47, 21, 14 |
| Display ST7262 data — green G0–G5 | GPIO5, 6, 7, 15, 16, 4 |
| Display ST7262 data — blue B0–B4 | GPIO8, 3, 46, 9, 1 |
| Display DE / VSYNC / HSYNC / PCLK | GPIO40 / GPIO41 / GPIO39 / GPIO42 |
| Touch GT911 SDA / SCL / RST | GPIO19 / GPIO20 / GPIO38 |
| Touch GT911 INT | GPIO18 (not connected on stock boards — R17 open) |
| Backlight PWM | GPIO2 |
| microSD CS / MOSI / SCK / MISO | GPIO10 / GPIO11 / GPIO12 / GPIO13 |
| USB-UART CH340C | UART0 TX=GPIO43, RX=GPIO44 |
| Expansion headers | P2: GPIO13, GPIO12, GPIO11, GPIO19 · P4: GPIO18, GPIO17, 3.3 V, GND |

Sources: [ESPHome device reference](https://devices.esphome.io/devices/sunton-esp32-8048s043c/),
[LCD Wizard board page](https://lcdwizard.com/boards/sunton-8048s043) and the
[ESP3D hardware reference](https://esp3d.io/esp3d-tft/version_1x/hardware/esp32-s3/sunton-43-8048/).

</details>

## Known limitations

- **No speaker.** The tag-scan/weight-stable chimes are silently skipped — the
  Settings screen hides the Sound toggle automatically, and the quick-settings
  drawer drops its Sound tile for the same reason.
- **No touch IRQ line.** On the stock board the GT911 interrupt net is not
  connected to GPIO18 (R17 is open), so the touchscreen driver polls every
  50 ms. Touch works normally.
- **Shared microSD SPI pins.** The PN532 uses GPIO11–13, which are also wired
  to the microSD slot. Don't use an SD card together with the NFC reader.
- **Display model alias.** ESPHome has no dedicated `ESP32-8048S043` entry in
  its `mipi_rgb` component yet, so the config uses the built-in
  `ESP32-8048S050` model: same ST7262 panel, 800×480, 16 MHz and the same
  pinout/porches as the 4.3″ board. If your revision shows sync glitches, the
  `display:` block can override the timing directly.
- **Limited free GPIOs.** Outside the display, touch, backlight and microSD,
  only GPIO17 and GPIO18 on P4 are free; GPIO19/20 are shared with the touch
  I²C bus. Plan peripherals accordingly.

## Setup & flashing

Wire the PN532 as above (or skip it), then follow the
[setup & flashing guide](setup.md), using
`espoolbuddy_console_esp32-8048s043.yaml` wherever it says `<console file>`.

The first flash goes over the onboard CH340C USB-C port; after that, updates
work over WiFi/OTA with the same command.
