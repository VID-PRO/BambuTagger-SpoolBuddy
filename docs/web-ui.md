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
When a label printer is configured, each spool card also shows an **Etikett
drucken** button (POST `/api/actions/print-label`). The search field forwards
the matching spools (`id`, `location_id`, `rgba`)
to Bambuddy's WLED spool search (180 ms debounce) and refreshes the highlight
every 60 seconds while the search stays open. Only a non-empty search text
triggers it; Bambuddy lights the WLED ranges configured on those spools'
storage locations. Clearing the search or leaving the page releases the
highlight.

## Lagerorte

WLED spool search configuration stored in Bambuddy (`wled_spool_search_config`):
enable/disable the search and LED appearance (brightness, highlight colour,
LED in spool colour). Below that, each storage location from Bambuddy has
optional WLED settings: WLED URL, segment ID (0–31), first LED (0–1199) and
LED count (1–1200; first + count ≤ 1200). Each location can be saved or
cleared (`wled_config` via `PATCH /api/v1/inventory/locations/{id}`)
independently; several locations may share a controller/segment as long as
their LED ranges do not overlap. **Testen** runs a WLED connection test
(`name`, `version`, LEDs, max. segments). **Von Bambuddy laden** / **Neu laden**
reads the configuration and locations from the backend;
**WLED-Konfiguration speichern** saves the global options. Save errors and test
results are shown inline on the page. On the full touch console the global
options are available under **Settings → Features** (WLED search, WLED
brightness, WLED color and Spool color) and are loaded from and saved to
Bambuddy.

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
configures the Bambuddy connection (URL and API key), the timezone, and the
label printer (Bambuddy's Roll (label printer tape) with adjustable label
length 20–200 mm, default 30 mm, the same fixed single-label templates and label fields as
Bambuddy, plus IP address/hostname — default `0.0.0.0` — and media width where
the compiled printer supports them; stored on the device and overriding the
YAML defaults).

## Language (Deutsch / English)

The web UI ships with a central DE/EN runtime (`web/public/i18n.js`, generated
from the translation dictionary and inlined into `index.html` as `/i18n.js`).
A small floating DE/EN switch is injected into every page; the whole React UI
(including dynamically rendered text and placeholders) is translated live via
a DOM observer. English also runs the runtime translation pass over time and
size formats (for example `1 Std 26 Min` → `1 h 26 min`).

Language state is persisted on the device in the stable NVS namespace
`spoolbuddy` under the key `language` (default `de`):

- `POST /api/language` with `{"language":"de"}` or `{"language":"en"}` stores
  the language in NVS, updates the running UI immediately and returns
  `{"ok":true,"language":"en","display_language":"en"}` (also available as
  `POST /api/actions/language`).
- `GET /api/language` returns the current language.
- `GET /api/config` returns `language`, `display.language`, `config.language`,
  `hostname` and `timezone`; `/api/meta` also includes `language`. On load the
  runtime reads `/api/config` and adopts the persisted language (localStorage
  is only the fallback when the server is unreachable, e.g. the static demo).

Display coupling: the same language flag drives the LVGL display through a
shared runtime state in `components/bambuddy_api/ui_i18n.h`. Both console UIs
(`espoolbuddy/app.yaml` and `app_lite.yaml`) run an idempotent localization
pass on their 400 ms UI tick that translates matching label texts through the
central dictionary (`bambuddy->localize_display_text(...)`). Switching the
language in the web UI therefore changes the live display within one tick and
survives reboots/OTA via NVS. Scope: navigation, Home screen, scale/NFC/tag
states, inventory/write labels, Settings rows, popups/status lines and the
Lite console's key texts. Dynamically formatted sentences (for example
`Spool #123`) and longer diagnostic messages without a dictionary entry stay in
their source language; user data (material, brand, spool names) is never
translated. The host simulator defaults to German as well, since no web
component/NVS is present there.

## Embedding & API

The UI sources live in `web/` (React + Vite) and are embedded as gzip-compressed
assets by `scripts/embed_web_spoolbuddy.py` into
`components/spoolbuddy_web/web_assets.*`. The component registers an
`AsyncWebHandler` on ESPHome's shared web server and executes all API requests
on the ESPHome main loop, so it never touches `bambuddy_api` state from the HTTP
task. The JSON API lives under `/api/*` (for example `/api/status`,
`/api/inventory`, `/api/actions/tare`, `/api/actions/tag-write`). WLED state is
in `/api/status` (`wled_config`, `wled_test`, `storage_locations[].wled_config`,
`location_wled_saving`, `location_wled_error`) with actions
`/api/actions/wled-search`, `/api/actions/wled-config`,
`/api/actions/wled-config-load`, `/api/actions/wled-test-connection`,
`/api/actions/locations-load` and `/api/actions/location-wled`. Label printer
state/settings are in `/api/status` (`label_printer`, including `busy`) with
`POST /api/actions/label-printer-config` and `POST /api/actions/print-label`
(`{"spool_id": N}`).

The web UI is included by the real device entry points via
`espoolbuddy/web_ui.yaml`; the host simulator configs do not include it. See
the [README](../README.md#web-interface) for the page overview and build
instructions.

---

<p align="center">
  <sub><a href="../README.md">← Back to README</a> · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
