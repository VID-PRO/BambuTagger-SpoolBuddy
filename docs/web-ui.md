<p align="center">
  <a href="../README.md"><img src="../Logo/klein.png" alt="BambuTagger" width="150"></a>
</p>

<p align="center">
  <a href="../README.md">← Back to README</a> · <a href="setup.md">Setup</a> · <a href="configuration.md">Configuration</a> · <a href="usage.md">Usage</a> · <a href="web-ui.md">Web UI</a> · <a href="troubleshooting.md">Troubleshooting</a>
</p>

---

# Web interface

Every real device configuration (ESPHome entry points) also embeds a
modern React + Vite web UI in the same dark, mint-accented design as
BambuTagger-Knomi and BambuTagger-Status. It is served on port 80 at
`http://<esphome name>.local` (default `http://bambutagger-spoolbuddy.local`)
or the device's IP address – in hotspot mode alongside the captive portal.

The UI is responsive, fully German, and updates live from the device. When no
device answers, it starts in demo mode (`?demo=1` forces it) with simulated
printer, NFC, scale and inventory data. The screenshots below were captured
from that demo mode.

## Overview

<p align="center">
  <img src="screenshots/overview.png" alt="SpoolBuddy web UI overview: backend, printer, NFC and scale health, live weight, current spool and quick actions" width="760">
</p>

Health tiles for the Bambuddy backend, printer, NFC reader and scale, the live
scale weight with tare and calibration actions, the current NFC tag/spool with
link/create/write/unlink actions, and plate-clear or archive prompts.

## Printer & AMS

<p align="center">
  <img src="screenshots/printer.png" alt="SpoolBuddy printer page: selected printer telemetry, AMS units and trays with assign/remove spool actions, smart plug toggles" width="760">
</p>

Selected printer telemetry, AMS units and trays with assign/remove spool
actions, and smart plug toggles.

## Inventory

<p align="center">
  <img src="screenshots/inventory.png" alt="SpoolBuddy inventory page: active spools with remaining filament, tag write/weigh/untag/archive actions, new-spool form and storage locations" width="760">
</p>

Active spools with remaining filament and fill bars, tag write / weigh / untag
/ archive actions, the new-spool form, and storage locations with tag linking.
The search field forwards the matching spools (`id`, `storage_location`,
`rgba`) to Bambuddy's WLED spool search (180 ms debounce). Bambuddy maps the
storage location onto the configured WLED shelves and lights the matching
spools; clearing the search or leaving the page releases the highlight.

## Lagerorte

WLED spool search configuration stored in Bambuddy (`wled_spool_search_config`):
enable/disable the search, location format (`{shelf}`, `{row}`, `{col}`),
LED appearance (brightness, highlight colour, pulse, LED in spool colour) and
up to 4 WLED shelves per Bambuddy (name, enabled, WLED URL, segment ID,
rows/cols, pixels per spool, max. 300 LEDs each). **Testen** runs a WLED
connection test (`name`, `version`, LEDs, max. segments). **Von Bambuddy laden**
reads the configuration from the backend; **WLED-Konfiguration speichern** saves
it there. Save errors and test results are shown inline on the page.

## Network

<p align="center">
  <img src="screenshots/network.png" alt="SpoolBuddy network page: WiFi status, SSID and password fields, hotspot and captive-portal information" width="760">
</p>

WiFi status and credentials, plus hotspot and captive-portal information.

## System

<p align="center">
  <img src="screenshots/system.png" alt="SpoolBuddy system page: device and firmware info, memory usage, active tag-write status and reboot" width="760">
</p>

Device and firmware information, memory usage, active tag-write status and
reboot. Firmware updates (GitHub release or local upload) also show their
status and progress on the console display while they run. The page also
configures the Bambuddy connection (URL and API key) and the timezone.

## Embedding & API

The UI sources live in `web/` (React + Vite) and are embedded as gzip-compressed
assets by `scripts/embed_web_spoolbuddy.py` into
`components/spoolbuddy_web/web_assets.*`. The component registers an
`AsyncWebHandler` on ESPHome's shared web server and executes all API requests
on the ESPHome main loop, so it never touches `bambuddy_api` state from the HTTP
task. The JSON API lives under `/api/*` (for example `/api/status`,
`/api/inventory`, `/api/actions/tare`, `/api/actions/tag-write`); WLED state is
in `/api/status` (`wled_config`, `wled_test`) with actions
`/api/actions/wled-search`, `/api/actions/wled-config`,
`/api/actions/wled-config-load` and `/api/actions/wled-test-connection`.

The web UI is included by the real device entry points via
`espoolbuddy/web_ui.yaml`; the host simulator configs do not include it. See
the [README](../README.md#web-interface) for the page overview and build
instructions.

---

<p align="center">
  <sub><a href="../README.md">← Back to README</a> · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
