<p align="center">
  <img src="Logo/klein.png" alt="BambuTagger" width="220">
</p>

<h1 align="center">BambuTagger - SpoolBuddy</h1>

<p align="center">
  <strong>Turn ESP32-S3 boards into an NFC-tagged filament spool tracker for Bambuddy</strong><br>
  Scan a tag · load it into your AMS · identified and assigned automatically · no Raspberry Pi, no Linux image
</p>

<p align="center">
  <a href="https://www.bambutagger.de"><img alt="BambuTagger" src="https://img.shields.io/badge/BambuTagger-Project-00C64D?style=flat-square"></a>
  <img alt="Platform" src="https://img.shields.io/badge/Platform-ESP32--S3-2D2D2D?style=flat-square">
  <img alt="Framework" src="https://img.shields.io/badge/Framework-ESPHome-2D2D2D?style=flat-square">
  <img alt="Web UI" src="https://img.shields.io/badge/Web_UI-React_%2B_Vite-61DAFB?style=flat-square">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square"></a>
  <a href="https://ko-fi.com/bambutagger"><img alt="Ko-fi" src="https://img.shields.io/badge/Ko--fi-Support-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white"></a>
</p>

**English** | [Deutsch](README-de.md)

<p align="center">
  <img src="docs/images/ui/full/pandatouch-ams.png" alt="BambuTagger - SpoolBuddy console showing the AMS tab: Pi-style cards for each AMS unit of the selected printer with temperature/humidity indicators, spool colours, materials and remaining-filament bars" width="640"><br>
  <sub><b>Console · AMS view</b> — every loaded spool with its material, Bambuddy spool ID and remaining filament. <a href="#using-it-day-to-day">More screens below.</a></sub>
</p>

It's based on the open-source
[ESPoolBuddy](https://github.com/CSchlipp/espoolbuddy)
project — ESPHome firmware that runs natively on ESP32 instead of a Raspberry Pi.
Not sure which one suits you? See the
**[BambuTagger - SpoolBuddy vs. SpoolBuddy comparison](docs/comparison.md)** for an honest
look at features and cost.

---

## How it fits together

![Architecture: this repo builds firmware for both the Scale and the Console, which talk to an external Bambuddy backend and printer](docs/images/architecture-overview.svg)

A setup is built around a **Console**; weighing is optional and can be either
built into the console or provided by a separate **Scale** device:

- **Console** — a touchscreen that shows AMS/filament status, lets you scan,
  assign, and browse spools, and optionally shows live scale weight. It's
  the only device that talks to Bambuddy directly.
  - **Scale on the Panda Touch:** the Panda Touch can read a load cell
    directly — add a **NAU7802** load-cell ADC and load cell to its rear I²C
    port, shared with the PN532 (**0x2A** and **0x24**). No separate Scale
    device is needed: the console weighs locally and reports the weight to
    Bambuddy. Tare and calibration are stored on the device and in Bambuddy.
    The default `espoolbuddy_console_pandatouch.yaml` already uses this
    `scale: type: local` setup. See
    [Built-in load cell](docs/console-builtin-scale.md) for wiring and notes.
  - The WT32-SC01 Plus can also use a built-in
    [SpoolmanScale NAU7802](docs/console-builtin-scale.md#spoolmanscale-hardware-nau7802)
    or the [SpoolEase Duo HX711 wiring](docs/console-builtin-scale.md#spoolese-duo-wiring-hx711)
    (`espoolbuddy_console_scale_hx711.yaml`), and the Sunton ESP32-8048S043
    and ESP32-8048S070 use the same external NAU7802 as the Panda Touch.
- **Scale** *(optional, separate device)* — a load cell + NFC reader that
  weighs a spool and pushes the reading straight to the console, which
  relays it to Bambuddy. It never talks to Bambuddy itself, so it just
  needs to know where the console is on your network. Use it when you want
  a dedicated weighing station or one scale feeding several consoles.

Bambuddy and your Bambu Lab printer are separate, existing projects this
firmware talks to over the network — you'll need a
[Bambuddy](https://github.com/maziggy/bambuddy) instance running first.
SpoolBuddy registers with Bambuddy using its runtime network hostname (from
**Settings → WiFi** / NVS, e.g. `bambutagger-spoolbuddy`); the YAML option
`bambuddy_api.hostname` is only a fallback.

---

## WLED spool search

SpoolBuddy works with Bambuddy's **WLED spool search** feature to locate
spools in the cabinet on WLED strips:

- Type search text in the **Inventory** page (web UI, or the Inventory tab on
  the full touch console). SpoolBuddy sends the matching spools (`id`,
  `location_id`, `rgba`) to Bambuddy's
  `POST /api/v1/inventory/wled-search/highlight`; forwarding runs on a small
  coalescing worker task so typing never blocks the UI.
- Bambuddy reads the WLED settings stored on each spool's **storage location**
  (controller URL, segment ID 0–31, first LED and LED count, max 1200 LEDs per
  location) and drives the matching LED ranges in the spool's colour or the
  highlight colour. An empty search text highlights nothing, even when filters
  are set.
- Clearing the search (or showing the unfiltered inventory) sends an empty
  list and clears the highlight; touched segments are unfrozen again. Leaving
  the Inventory page in the web UI also clears it. While a search stays open,
  SpoolBuddy refreshes the highlight so Bambuddy's 2-minute expiry does not
  clear it (web UI and touch console both refresh automatically).
- The highlight works for both the built-in Bambuddy inventory and Spoolman
  spools, because SpoolBuddy includes the storage location ID and colour in the
  payload. Spools without an assigned storage location are not highlighted.

### WLED configuration

The SpoolBuddy web UI page **Lagerorte** (`#/locations`) reads and edits
Bambuddy's WLED spool search configuration
(`GET/PUT /api/v1/inventory/wled-search/config`, stored in Bambuddy's settings
key `wled_spool_search_config`) and each storage location's optional
`wled_config`:

- Enable/disable the spool search and choose brightness, highlight colour and
  spool colour (one colour per spool; multiple matching spools on one location
  use the highlight colour). On the full touch console the same global
  options live under **Settings → Features** (WLED search, WLED brightness,
  WLED color and Spool color), loaded from and saved to Bambuddy.
- Per storage location (listed from Bambuddy with its full nested path, e.g.
  `Billy-01 / Row 1 Col 1`): WLED base URL, segment ID (0–31), first LED
  (0–1199) and LED count (1–1200; first + count ≤ 1200). Save via
  `PATCH /api/v1/inventory/locations/{id}`, or remove the WLED settings with
  **WLED entfernen**. **Testen** calls
  `POST /api/v1/inventory/wled-search/test-connection` and shows WLED name,
  version, LED count and segments.
- **Von Bambuddy laden** / **Neu laden** refresh the global configuration and
  the storage locations; **WLED-Konfiguration speichern** saves the global
  options. The same settings are available in Bambuddy under **Settings → WLED
  → Spool search highlighting** and in the storage location editor.
- State is exposed in `/api/status` (`wled_config`, `wled_test`,
  `storage_locations[].wled_config`, `location_wled_saving`,
  `location_wled_error`); actions are `/api/actions/wled-search`,
  `/api/actions/wled-config`, `/api/actions/wled-config-load`,
  `/api/actions/wled-test-connection`, `/api/actions/locations-load` and
  `/api/actions/location-wled`.

The previous BambuTagger-BuddySearch forwarding (device host list, mDNS
discovery and NVS-pushed shelf configuration) has been removed; existing NVS
keys are simply ignored.

---

## Pick your console

| | [WT32-SC01 Plus](docs/console-wt32sc01.md) | [Panda Touch](docs/console-pandatouch.md) | [Sunton ESP32-8048S043](docs/console-esp32-8048s043.md) | [Sunton ESP32-8048S070](docs/console-esp32-8048s070.md) | [Lite](docs/console-lite.md) |
| --- | --- | --- | --- | --- | --- |
| Screen | 3.5″, 480×320 | 5″, 800×480 | 4.3″, 800×480 | 7.0″, 800×480 | 1.47″, 172×320 (Waveshare ESP32-S3-Touch-LCD-1.47) |
| NFC built in | ✅ PN532 on SPI | ✅ PN532 on I²C | ✅ PN532 on I²C | ✅ PN532 on I²C | ✅ PN532 on I²C |
| Scale | ✅ HX711 | ✅ NAU7802 on I²C | ✅ NAU7802 on I²C | ✅ NAU7802 on I²C | ✅ NAU7802 on I²C |
| Speaker built in | ✅ | ❌ | ❌ | ✅ | ❌ |
| 3D-printed case | [SpoolEase](https://github.com/VID-PRO/BambuTagger-SpoolBuddy/blob/main/3DPrints/BambuTagger-SpoolBuddy-Ease.3mf) | [PandaTouch](https://github.com/VID-PRO/BambuTagger-SpoolBuddy/blob/main/3DPrints/BambuTagger-SpoolBuddy.3mf) | — | — | — |
| Why pick it | Full feature set, smaller footprint | Bigger screen, one self-contained board, less to wire | Cheap, widely available 800×480 board; NFC on the free microSD/header pins | Bigger 7″ screen on the same cheap 800×480 Sunton RGB board; onboard speaker and NFC/scale on the header pins | Tiny and cheap; scan, load and Quick Weight with almost no tapping. No on-device spool management |

The WT32-SC01 Plus, Panda Touch and Sunton ESP32-8048S043/ESP32-8048S070 run
the identical tabbed UI — only the hardware pinout differs. The Lite runs a
compact single-screen UI on top of the same firmware logic. Whichever you
pick, you can add a [Scale](docs/scale.md) later for automatic weighing — it
brings its own NFC reader too, and it can feed several consoles at once.

## Display screenshots

Selected screenshots of the console displays in use (800×480 on the Panda Touch and 480×320 on the WT32-SC01 Plus, demo data).

<table>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-ams.png"><img src="docs/images/ui/full/pandatouch-ams.png" alt="Panda Touch AMS view showing loaded spools with material, colour and remaining filament" width="380"></a><br>
      <sub><b>Panda Touch · AMS</b> &ndash; 800×480 overview of all AMS trays with material, colour and remaining filament</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-inventory.png"><img src="docs/images/ui/full/pandatouch-inventory.png" alt="Panda Touch inventory view with search, material filters, spool cards and storage locations" width="380"></a><br>
      <sub><b>Panda Touch · Inventory</b> &ndash; searchable spool grid with material filters, remaining filament and storage locations</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-nfc-spool.png"><img src="docs/images/ui/full/pandatouch-nfc-spool.png" alt="Panda Touch NFC spool view with scanned spool, Quick Weight, Print Label and Done actions" width="380"></a><br>
      <sub><b>Panda Touch · NFC spool</b> &ndash; scanned spool ready to load, weigh or label</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-write.png"><img src="docs/images/ui/full/pandatouch-write.png" alt="Panda Touch Write Tag screen with Existing Spool, New Spool and Replace Tag tabs" width="380"></a><br>
      <sub><b>Panda Touch · Write tag</b> &ndash; existing spool, new spool and replace tag tabs</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/ams.png"><img src="docs/images/ui/full/ams.png" alt="WT32-SC01 Plus 480x320 AMS view with spool cards and remaining filament" width="380"></a><br>
      <sub><b>WT32-SC01 Plus · AMS</b> &ndash; compact 480×320 AMS overview</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/nfc-spool.png"><img src="docs/images/ui/full/nfc-spool.png" alt="WT32-SC01 Plus 480x320 NFC spool view with Quick Weight, Print Label and Done actions" width="380"></a><br>
      <sub><b>WT32-SC01 Plus · NFC spool</b> &ndash; scanned spool with quick actions on 480×320</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/quick-weight.png"><img src="docs/images/ui/full/quick-weight.png" alt="WT32-SC01 Plus 480x320 Quick Weight screen with spool and weight" width="380"></a><br>
      <sub><b>WT32-SC01 Plus · Quick Weight</b> &ndash; weighing screen at 480×320</sub>
    </td>
  </tr>
</table>

The screenshots show the on-device console UI with demo data.

---

## Get building

1. Get [Bambuddy](https://github.com/maziggy/bambuddy) running and grab an
   API key from its device settings.
2. Pick a console above and open its page for the parts list, wiring, and
   case options.
3. Follow the [setup & flashing guide](docs/setup.md) — install ESPHome, grab
   the one config file for your device, fill in your WiFi/Bambuddy details,
   and flash it. No clone needed; the config pulls everything else itself.
4. Optional: build a [Scale](docs/scale.md) too, for automatic spool
   weighing.

---

## Web interface

Every device configuration also embeds a modern web UI (same design as
BambuTagger-Knomi/Status) served on port 80 at `http://<esphome name>.local`
(default `http://bambutagger-spoolbuddy.local`) or the device's IP – in hotspot
mode alongside the captive portal.

<table>
  <tr>
    <td align="center" colspan="2">
      <a href="docs/screenshots/overview.png"><img src="docs/screenshots/overview.png" alt="BambuTagger SpoolBuddy web UI overview in demo mode: backend, printer, NFC and scale health, live weight, current spool and quick actions" width="640"></a><br>
      <sub><b>Web UI overview</b> — live backend/printer/NFC/scale status, scale weight and current spool (demo mode). <a href="docs/web-ui.md">More screens and details.</a></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/printer.png"><img src="docs/screenshots/printer.png" alt="Printer page with selected printer telemetry, AMS trays and smart plug toggles" width="380"></a><br>
      <sub><b>Drucker &amp; AMS</b> — printer telemetry, AMS trays and smart plug toggles</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/inventory.png"><img src="docs/screenshots/inventory.png" alt="Inventory page with active spools, remaining filament, tag actions and storage locations" width="380"></a><br>
      <sub><b>Inventory</b> — active spools, remaining filament, tag actions and storage locations</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/network.png"><img src="docs/screenshots/network.png" alt="Network page with WiFi status, credentials and hotspot information" width="380"></a><br>
      <sub><b>Netzwerk</b> — WiFi status, credentials and hotspot / captive-portal info</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/system.png"><img src="docs/screenshots/system.png" alt="System page with device and firmware info, memory usage, active tag-write status and reboot" width="380"></a><br>
      <sub><b>System</b> — device/firmware info, memory usage, tag-write status and reboot</sub>
    </td>
  </tr>
</table>

Screenshots are taken from the built-in demo mode (`?demo=1`) of the embedded web UI.

| Page | Description |
| --- | --- |
| **Übersicht** | Backend/printer/NFC/scale health, live weight with tare & calibration, current NFC tag/spool with link/create/write/unlink actions, plate-clear & archive prompts |
| **Drucker** | Selected printer telemetry, AMS units/trays with assign/remove spool, smart plug toggles |
| **Inventar** | Active spools with remaining filament, tag write / weigh / **Etikett drucken** / untag / archive, new-spool form, storage locations with tag linking; search matches light up the WLED ranges of their storage locations via Bambuddy's WLED spool search |
| **Lagerorte** | Bambuddy WLED spool search configuration: LED appearance and per-location WLED ranges (URL, segment, first LED, LED count) with connection test; locations shown with full path; load from and save to Bambuddy |
| **Netzwerk** | WiFi status and credentials, hotspot/captive-portal info |
| **System** | Device/firmware info, memory, active tag-write status, Bambuddy settings, timezone, label printer settings (IP/host default `0.0.0.0`, media width, template incl. **Roll (Labelprinter-Band)** with label length 20–200 mm / default 30 mm, Bambuddy single-label templates and label fields), GitHub-release & local OTA update (status and progress shown on the console display), reboot |

The UI sources live in `web/` (React + Vite) and are embedded as gzip-compressed
assets by `scripts/embed_web_spoolbuddy.py` into
`components/spoolbuddy_web/web_assets.*`. The component registers an
`AsyncWebHandler` on ESPHome's shared web server and executes all API requests
on the ESPHome main loop, so it never touches `bambuddy_api` state from the
HTTP task. The JSON API lives under `/api/*` (e.g. `/api/status`,
`/api/inventory`, `/api/actions/tare`, `/api/actions/tag-write`).

The web UI is included by the real device entry points via
`espoolbuddy/web_ui.yaml`; the host simulator configs do not include it. When no
device answers, the hosted UI starts in demo mode (`?demo=1` forces it).

---

## Using it day to day

Scan a tag, load the spool, watch it get assigned in Bambuddy — most of it
just works without you thinking about it.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/ui/full/ams-slot.png" alt="AMS slot detail popup: spool brand and material, colour, temperature range, AMS and slot, remaining weight, and Print Label and Clear Assignment buttons" width="380"><br>
      <sub><b>AMS slot</b> — tap a slot for its spool's details</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/ui/full/nfc-spool.png" alt="Home scan flow after scanning a tag: spool name, colour, remaining weight and actions" width="380"><br>
      <sub><b>NFC</b> — scanned spool, ready to load into the AMS</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/ui/full/nfc-unlinked.png" alt="Home scan flow for a tag that isn't linked to any spool, with Add to Inventory and Assign Spool buttons" width="380"><br>
      <sub><b>Unknown tag</b> — add it to the inventory or link an existing spool</sub>
    </td>
    <td align="center">
      <img src="docs/images/ui/full/quick-settings.png" alt="Quick settings drawer with smart plug power and printer tiles" width="380"><br>
      <sub><b>Quick settings</b> — swipe down for power plug and printer</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/images/ui/lite/nfc-spool.png" alt="Lite console: weight, scanned PLA Silk Gold spool with an 'Insert into AMS' countdown and a Quick Weight button" width="172">
      <img src="docs/images/ui/lite/assigned.png" alt="Lite console: the spool confirmed as loaded into AMS-A, slot 4" width="172">
      <img src="docs/images/ui/lite/settings.png" alt="Lite console settings: printer and power tiles, tare, calibrate, brightness, sleep" width="172"><br>
      <sub><b><a href="docs/console-lite.md">Lite console</a></b> — the same scan, load and weigh loop on a 1.47″ screen</sub>
    </td>
  </tr>
</table>

See
**[Using the device](docs/usage.md)** for the full walkthrough: auto-assign,
unlinked tags, weighing, writing tags, sleep behavior, and what the status
LEDs mean.

On the full console UI, a tag write first asks whether **1 Tag** or **2 Tags**
should be written, then offers **Print Label** / **No** after success. A
firmware update started from the web UI is shown on the console display with
its status and a progress bar (and wakes the screen while it runs).

---

## More documentation

- **[Web UI](docs/web-ui.md)** — page-by-page screenshots and details for the embedded web interface
- **[BambuTagger - SpoolBuddy vs. SpoolBuddy](docs/comparison.md)** — how this compares
  to the official Raspberry Pi client, feature by feature and on cost
- **[Setup & flashing](docs/setup.md)** — install ESPHome, secrets, first
  flash, OTA updates (with status/progress on the display)
- **[Built-in load cell](docs/console-builtin-scale.md)** - optional:
  one box on [SpoolmanScale hardware](docs/console-builtin-scale.md#spoolmanscale-hardware-nau7802)
  or the [SpoolEase Duo HX711 wiring](docs/console-builtin-scale.md#spoolese-duo-wiring-hx711);
  custom hand-wired HX711 notes are on the same page
- **[Label printer](docs/label-printer.md)** — optional: print spool labels
  on a Brother QL on the network (TCP 9100, directly or through a
  BambuTagger-LabelBuddy bridge; other printer packages are described in the
  docs), from the spool screen, an AMS slot, the web UI's **Etikett drucken**
  button in the inventory, or directly after a full console tag write. The
  template (Bambuddy's **Roll (Labelprinter-Band)** with adjustable label
  length 20–200 mm, default 30 mm, or Bambuddy's fixed single-label
  templates), label fields, IP address/hostname (default `0.0.0.0`), media
  width (default `38` mm) and printer choice are configurable at runtime in
  the web UI under **System → Labelprinter** and on the full touch console
  under **Settings → System → Label printer**; the values are stored in
  flash and override the YAML defaults
- **[Configuration reference](docs/configuration.md)** — every tunable
  setting, what it does, and its default
- **[API reference](docs/api-reference.md)** — the Bambuddy endpoints this
  firmware calls, for anyone working on the backend side
- **[Troubleshooting](docs/troubleshooting.md)** — fixes for the most common
  hiccups
- **[Development / repo layout](docs/development.md)** — for anyone poking
  at the code

---

## Credits & related projects

This project stands on the shoulders of three other open-source projects:

- **[Bambuddy](https://github.com/maziggy/bambuddy)** by
  [maziggy](https://github.com/maziggy) — the backend server this firmware
  talks to. It manages your spool inventory, Bambu Lab printer/AMS polling,
  and the original Raspberry-Pi SpoolBuddy client that this firmware
  reimplements. **You need a running Bambuddy instance before an
  BambuTagger - SpoolBuddy device is useful** — see its repo for setup.
- **[ESPoolBuddy](https://github.com/CSchlipp/espoolbuddy)** by
  [CSchlipp](https://github.com/CSchlipp) — the original ESP32/ESPHome
  SpoolBuddy client that BambuTagger - SpoolBuddy is based on.
- **[SpoolEase](https://github.com/yanshay/SpoolEase)** by
  [yanshay](https://github.com/yanshay) ([spoolease.io](https://www.spoolease.io/))
  — the hardware design the WT32-SC01 Plus console is built around. The
  console/scale wiring and two-device concept are based on SpoolEase's
  excellent [hardware build guide](https://docs.spoolease.io/docs/build-setup/console-build)
  and case designs on [MakerWorld](https://makerworld.com/en/models/1138678-spoolease-console-nfc-rfid-filament-management).
  BambuTagger - SpoolBuddy reuses that hardware but is a from-scratch ESPHome firmware
  speaking the Bambuddy API — it's not SpoolEase's firmware and isn't
  affiliated with or supported by the SpoolEase project.

If you're already running Bambuddy, maybe already have SpoolEase hardware on
hand, and want a dedicated NFC console/scale for it, you're in the right
place.

---

## License & Disclaimer

**AGPL-3.0** (GNU Affero General Public License v3.0) — see [LICENSE](LICENSE).

This project is provided for informational and educational purposes only.
By using it, you accept the following:

- **Work at your own risk** — you're solely responsible for your safety and
  the proper handling of all electrical components.
- **No liability** — I'm not liable for any damages, injuries, or losses
  resulting from the use or misuse of the information and files provided.
- **No warranty** — this has been tested on my own workbench, but there's
  no guarantee it'll work flawlessly in your environment, given variations
  in component quality and assembly skill.

---

## Support this project

If BambuTagger - SpoolBuddy saved you a trip to the hardware store or an evening of
sorting spools, consider [starring the repo](https://github.com/VID-PRO/BambuTagger-SpoolBuddy) —
it helps others find it — or supporting ongoing development via
[Ko-fi](https://ko-fi.com/bambutagger). Any of these is appreciated, none is
expected.

---

<p align="center">
  <sub>Built with ♥ for the 3D-printing community · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
