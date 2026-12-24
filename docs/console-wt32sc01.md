<p align="center">
  <a href="../README.md"><img src="../Logo/klein.png" alt="BambuTagger" width="150"></a>
</p>

<p align="center">
  <a href="../README.md">← Back to README</a> · <a href="setup.md">Setup</a> · <a href="configuration.md">Configuration</a> · <a href="usage.md">Usage</a> · <a href="web-ui.md">Web UI</a> · <a href="troubleshooting.md">Troubleshooting</a>
</p>

---

# Console build: WT32-SC01 Plus

This is the **recommended** console build — a 3.5″ touchscreen with NFC and a
speaker built in. Firmware: [`espoolbuddy_console.yaml`](../espoolbuddy_console.yaml).

<img src="images/ui/full/ams.png" alt="AMS tab at 480×320" width="360">

*The AMS tab at 480×320. See [Using the device](usage.md) for the other screens.*

Prefer a bigger screen and fewer parts to source instead? See the
[Panda Touch console](console-pandatouch.md) build.

## Bill of materials

| Part | Notes |
|---|---|
| [WT32-SC01 Plus](https://en.wireless-tag.com/product-item-26.html) | ESP32-S3, 3.5″ 480×320 touchscreen, onboard I2S speaker amp |
| PN532 NFC module | **SPI mode** — set the module's DIP switches/jumpers to SPI, not I²C/UART |
| USB-C cable | For the first (wired) flash and power. If used with the battery, angled connectors like [this](https://de.aliexpress.com/item/1005007470552376.html) are recommended |
| JST 1.25 mm cable | 8-wire or 7-wire cable for the 8-pin I/O connector; with the 8-wire cable leave the 8th wire unconnected |
| [Speaker](https://de.aliexpress.com/item/1005005699690954.html) | (Optional) Adds fancy beeps when something happens. Basically any speaker should work, just notice the JST 1.25 connector. |
| 18650 LiPo Battery | (Optional) For mobile/battery-powered use. Confirm the polarity of the battery connector matches the requirements of the Adafruit PowerBoost board! |
| [Adafruit PowerBoost 1000C](https://www.adafruit.com/product/2465) | (Optional) Only needed if you add the LiPo battery — boosts/charges it |
| [Magnetic charging connector](https://de.aliexpress.com/item/1005007988032729.html) | (Optional) Also only needed with the LiPo — lets you charge it without opening the case. Pick one with a **fixed polarity**, so it can only be attached one way! |

## Wiring

The wiring follows the [SpoolEase Duo build](https://www.spoolease.io/docs/build-setup/duo-build)
for the WT32-SC01 Plus connectors: the PN532 connects to the **8-pin I/O
connector** (starting at the pin marked `+`). If you add a built-in scale, the
HX711 goes to the separate **7-pin DEBUG connector** as described in
[Built-in load cell](console-builtin-scale.md#spoolese-duo-wiring-hx711).

> The wiring below uses **IRQ mode** for the PN532 (interrupt-driven - the
> firmware reacts to a tag instantly instead of polling). If you skip the
> IRQ wire, the firmware falls back to polling every `poll_interval` ms -
> still works, just slightly slower to react.

![Console wiring: WT32-SC01 Plus to PN532 over SPI](images/wiring-console-nfc.svg)

| PN532 pin | 8-pin I/O pin | WT32-SC01 Plus GPIO | Notes |
|---|---|---|---|
| VCC | 1 (`+`) | +5 V | |
| GND | 2 (`-`) | GND | |
| SS (CS) | 3 | GPIO10 | Chip select |
| MOSI | 4 | GPIO11 | Controller-out / Peripheral-in |
| MISO | 5 | GPIO12 | Controller-in / Peripheral-out |
| SCK | 6 | GPIO13 | SPI clock |
| IRQ | 7 | GPIO14 | Open-drain; firmware enables an internal pull-up |
| - | 8 | GPIO21 | Leave unconnected |

Set the PN532 DIP switches to SPI mode: with the switches at the bottom right,
left switch down and right switch up.

The display, touch controller and backlight are already wired internally on
the WT32-SC01 Plus board — nothing to connect for those.

<details>
<summary>Internal WT32-SC01 Plus pin map (reference only, already wired on-board)</summary>

| Function | GPIO |
|---|---|
| Display WR/clock (8080 parallel) | GPIO47 |
| Display data bus D0–D7 | GPIO9, 46, 3, 8, 18, 17, 16, 15 |
| Display reset | GPIO4 |
| Touch (FT6336U) SDA / SCL / INT | GPIO6 / GPIO5 / GPIO7 (I²C addr `0x38`) |
| Backlight (PWM) | GPIO45 |
| Speaker I2S LRCLK / BCLK / DOUT | GPIO35 / GPIO36 / GPIO37 |

</details>

### Optional: speaker & battery power

![Console optional wiring: speaker JST and PowerBoost 1000C battery](images/wiring-console-power-audio.svg)

- **Speaker** — the WT32-SC01 Plus has a 2-pin JST speaker connector wired
  internally to its I2S DAC/class-D amp — nothing to configure. Plug in any
  8 Ω, ~1 W speaker and the firmware's chimes (tag-scan / weight-stable)
  play automatically; leave it unplugged and the console works identically,
  just silently.
- **Battery power** — entirely optional; the console runs fine on permanent
  USB-C power with no battery at all. If you want cordless use:
  1. Wire a single-cell 3.7 V LiPo (JST-PH connector) to the PowerBoost
     1000C's `BAT` input. Watch the polarity!
  2. Connect the PowerBoost's USB-A output to the WT32-SC01 Plus's USB-C
     power input. Its load-sharing charger runs the console *and* charges
     the battery at the same time whenever USB power is present.
  3. Wire the PowerBoost's USB/GND pins to a **magnetic pogo-pin connector**
     mounted at the bottom of the case, so you can dock a charger to top up
     the battery without opening the enclosure. Watch the polarity here too
     — make sure the cable can't be connected backwards!

  On battery, **Settings → WiFi in sleep → Off** gives the longest runtime:
  WiFi turns off and the ESP32 light-sleeps while the screen is asleep, so
  Bambuddy shows the console as offline until it wakes. **Power Save** keeps it
  online, sending a heartbeat every `heartbeat_interval` (10 s by default).

## 3D printed case

This firmware doesn't require any particular case — it works with **any
existing SpoolEase case model**, since the hardware (WT32-SC01 Plus + PN532)
and mounting are the same:

- **Regular case** (no battery/speaker): SpoolEase's own
  [console case](https://makerworld.com/en/models/1138678-spoolease-console-nfc-rfid-filament-management)
  on MakerWorld.
- **Handheld case with optional battery/speaker**: if you're adding the
  battery bundle above, [my own case](https://makerworld.com/en/models/3043887-nfc-handheld-case-bambuddy-spoolease-and-more#profileId-3423196)
  has a battery compartment and a cutout for the magnetic pogo-pin connector
  that the stock SpoolEase case doesn't. The battery bundle is optional here
  too — this case also works wired directly to USB-C, no battery/PowerBoost
  at all, same as any SpoolEase case.

<table>
  <tr>
    <td align="center" width="50%">
      <a href="https://makerworld.com/en/models/3043887-nfc-handheld-case-bambuddy-spoolease-and-more#profileId-3423196"><img src="images/makerworld-wt32-handheld-case.jpg" alt="NFC Handheld Case running BambuTagger - SpoolBuddy" width="380"></a><br>
      <sub><a href="https://makerworld.com/en/models/3043887-nfc-handheld-case-bambuddy-spoolease-and-more#profileId-3423196">NFC Handheld Case</a>, running BambuTagger - SpoolBuddy</sub>
    </td>
    <td align="center" width="50%">
      <a href="https://makerworld.com/en/models/1138678-spoolease-console-nfc-rfid-filament-management"><img src="https://makerworld.bblmw.com/makerworld/model/US5601c68b5bd9e6/design/2025-12-10_ce6e819907257.jpg?x-oss-process=image/resize,w_800" alt="SpoolEase console case" width="380"></a><br>
      <sub><a href="https://makerworld.com/en/models/1138678-spoolease-console-nfc-rfid-filament-management">SpoolEase Console case</a> (photo: SpoolEase, running its own firmware)</sub>
    </td>
  </tr>
</table>

## Setup & flashing

Once it's wired up, head to the [setup & flashing guide](setup.md) — use
`espoolbuddy_console.yaml` wherever it says `<console file>`.

---

<p align="center">
  <sub><a href="../README.md">← Back to README</a> · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
