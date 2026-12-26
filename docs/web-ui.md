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
The search field forwards the matching spool IDs to all configured
BuddySearch devices (up to 8, configured under **System → BuddySearch**).
Each device marks those spools on its own shelf LEDs; clearing the search
clears the BuddySearch highlight on all devices.

## Lagerorte

Central Location-Format, LED appearance (brightness, highlight colour, pulse,
LED in spool colour) and shelf configuration for all configured BuddySearch
devices (up to 8 devices, max. 4 shelves each). **Von Geräten laden** reads the
current settings and allowed LED GPIOs from every BuddySearch; **Speichern &
an alle Geräte verteilen** stores the settings on the SpoolBuddy and pushes
Location-Format, LED appearance and shelves to every device asynchronously.
Per-device progress and errors are shown on the device cards.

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
configures the BuddySearch host list (up to 8 hostnames/IPs) including
**BuddySearch-Geräte suchen** (local mDNS discovery verified via `/api/meta`,
with one-click add of the mDNS name (`*.local`, IP fallback) to the list) and
the timezone.

## Embedding & API

The UI sources live in `web/` (React + Vite) and are embedded as gzip-compressed
assets by `scripts/embed_web_spoolbuddy.py` into
`components/spoolbuddy_web/web_assets.*`. The component registers an
`AsyncWebHandler` on ESPHome's shared web server and executes all API requests
on the ESPHome main loop, so it never touches `bambuddy_api` state from the HTTP
task. The JSON API lives under `/api/*` (for example `/api/status`,
`/api/inventory`, `/api/actions/tare`, `/api/actions/tag-write`).

The web UI is included by the real device entry points via
`espoolbuddy/web_ui.yaml`; the host simulator configs do not include it. See
the [README](../README.md#web-interface) for the page overview and build
instructions.

---

<p align="center">
  <sub><a href="../README.md">← Back to README</a> · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
