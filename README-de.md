<p align="center">
  <img src="Logo/klein.png" alt="BambuTagger" width="220">
</p>

<h1 align="center">BambuTagger - SpoolBuddy</h1>

<p align="center">
  <strong>Verwandelt ESP32-S3-Boards in eine NFC-Tag-basierte Filamentspulen-Verwaltung für Bambuddy</strong><br>
  Tag scannen · in den AMS laden · automatisch erkannt und zugewiesen · kein Raspberry Pi, kein Linux-Image
</p>

<p align="center">
  <a href="https://www.bambutagger.de"><img alt="BambuTagger" src="https://img.shields.io/badge/BambuTagger-Project-00C64D?style=flat-square"></a>
  <img alt="Platform" src="https://img.shields.io/badge/Platform-ESP32--S3-2D2D2D?style=flat-square">
  <img alt="Framework" src="https://img.shields.io/badge/Framework-ESPHome-2D2D2D?style=flat-square">
  <img alt="Web UI" src="https://img.shields.io/badge/Web_UI-React_%2B_Vite-61DAFB?style=flat-square">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square"></a>
  <a href="https://ko-fi.com/bambutagger"><img alt="Ko-fi" src="https://img.shields.io/badge/Ko--fi-Support-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white"></a>
</p>

[English](README.md) | **Deutsch**

<p align="center">
  <img src="docs/images/ui/full/pandatouch-ams.png" alt="BambuTagger - SpoolBuddy Konsole mit AMS-Tab: Pi-ähnliche Karten für jede AMS-Einheit des gewählten Druckers mit Temperatur-/Feuchtigkeitsanzeigen, Spulenfarben, Materialien und Restfilament-Balken" width="640"><br>
  <sub><b>Konsole · AMS-Ansicht</b> — jede geladene Spule mit ihrem Material, ihrer Bambuddy-Spulen-ID und dem Restfilament. <a href="#im-alltag-verwenden">Weitere Screens siehe unten.</a></sub>
</p>

Es basiert auf dem Open-Source-Projekt
[ESPoolBuddy](https://github.com/CSchlipp/espoolbuddy)
— ESPHome-Firmware, die nativ auf ESP32 statt auf einem Raspberry Pi läuft.
Unsicher, welches das Richtige für Sie ist? Der
**[BambuTagger - SpoolBuddy vs. SpoolBuddy-Vergleich](docs/comparison.md)** bietet einen ehrlichen
Blick auf Funktionen und Kosten.

---

## Wie alles zusammenpasst

![Architektur: Dieses Repo baut Firmware für sowohl die Scale als auch die Console, die mit einem externen Bambuddy-Backend und Drucker sprechen](docs/images/architecture-overview.svg)

Ein Setup dreht sich um eine **Console**; Wiegen ist optional und kann entweder
in die Konsole integriert oder durch ein separates **Scale**-Gerät bereitgestellt
werden:

- **Console** — ein Touchscreen, der AMS-/Filamentstatus anzeigt und Ihnen das Scannen,
  Zuweisen und Durchstöbern von Spulen ermöglicht und optional das Live-Wiegengewicht
  zeigt. Sie ist das einzige Gerät, das direkt mit Bambuddy spricht.
  - **Waage am Panda Touch:** Der Panda Touch kann eine Wägezelle
    direkt auslesen — fügen Sie einen **NAU7802**-Wägezellen-ADC und eine Wägezelle
    an seinem hinteren I²C-Port hinzu, gemeinsam genutzt mit dem PN532 (**0x2A**
    und **0x24**). Kein separates Scale-Gerät nötig: Die Konsole wiegt lokal
    und meldet das Gewicht an Bambuddy. Tara und Kalibrierung werden auf dem Gerät
    und in Bambuddy gespeichert. Die Standard-Konfiguration `espoolbuddy_console_pandatouch.yaml`
    nutzt bereits dieses `scale: type: local`-Setup. Siehe
    [Eingebaute Wägezelle](docs/console-builtin-scale.md) für Verdrahtung und Hinweise.
  - Der WT32-SC01 Plus kann ebenfalls eine eingebaute
    [SpoolmanScale NAU7802](docs/console-builtin-scale.md#spoolmanscale-hardware-nau7802)
    oder die [SpoolEase Duo HX711-Verdrahtung](docs/console-builtin-scale.md#spoolese-duo-wiring-hx711)
    (`espoolbuddy_console_scale_hx711.yaml`) nutzen, und der Sunton ESP32-8048S043
    sowie ESP32-8048S070 verwenden denselben externen NAU7802 wie der Panda Touch.
- **Scale** *(optional, separates Gerät)* — eine Wägezelle + NFC-Leser, die
  eine Spule wiegt und den Messwert direkt an die Konsole schickt, die ihn
  an Bambuddy weiterleitet. Sie spricht nie selbst mit Bambuddy, sondern muss
  nur wissen, wo sich die Konsole in Ihrem Netzwerk befindet. Verwenden Sie sie,
  wenn Sie eine dedizierte Wägestation oder eine Waage für mehrere Konsolen möchten.

Bambuddy und Ihr Bambu-Lab-Drucker sind separate, bereits bestehende Projekte,
mit denen diese Firmware über das Netzwerk spricht — Sie benötigen zuerst eine
laufende [Bambuddy](https://github.com/maziggy/bambuddy)-Instanz.
SpoolBuddy registriert sich bei Bambuddy über seinen Laufzeit-Hostnamen im Netzwerk
(aus **Settings → WiFi** / NVS, z. B. `bambutagger-spoolbuddy`); die YAML-Option
`bambuddy_api.hostname` ist nur ein Fallback.

---

## WLED-Spulensuche

SpoolBuddy arbeitet mit der **WLED-Spulensuche** von Bambuddy zusammen, um Spulen
im Schrank auf WLED-Streifen zu finden:

- Suchtext auf der Seite **Inventory** eingeben (Web-Oberfläche oder Inventory-Tab
  auf der vollständigen Touch-Konsole). SpoolBuddy sendet die passenden Spulen (`id`,
  `location_id`, `rgba`) an Bambuddys
  `POST /api/v1/inventory/wled-search/highlight`; die Weiterleitung läuft in einer
  kleinen zusammenfassenden Worker-Aufgabe, damit die Eingabe die Oberfläche nie blockiert.
- Bambuddy liest die WLED-Einstellungen, die am jeweiligen **Lagerort** jeder Spule
  gespeichert sind (Controller-URL, Segment-ID 0–31, erste LED und LED-Anzahl, max. 1200 LEDs pro
  Lagerort), und steuert die passenden LED-Bereiche in der Spulenfarbe oder in der
  Hervorhebungsfarbe an. Ein leerer Suchtext hebt nichts hervor, selbst wenn Filter
  gesetzt sind.
- Das Leeren der Suche (oder das Anzeigen des ungefilterten Inventars) sendet eine leere
  Liste und löscht die Hervorhebung; berührte Segmente werden wieder entsperrt. Das Verlassen
  der Inventory-Seite in der Web-Oberfläche löscht sie ebenfalls. Solange eine Suche geöffnet
  bleibt, frischt SpoolBuddy die Hervorhebung auf, damit Bambuddys 2-Minuten-Ablauf sie nicht
  löscht (Web-Oberfläche und Touch-Konsole aktualisieren automatisch).
- Die Hervorhebung funktioniert für das eingebaute Bambuddy-Inventar und für Spoolman-
  Spulen, weil SpoolBuddy die Lagerort-ID und die Farbe im Payload mitschickt. Spulen ohne
  zugewiesenen Lagerort werden nicht hervorgehoben.

### WLED-Konfiguration

Die SpoolBuddy-Weboberflächenseite **Lagerorte** (`#/locations`) liest und bearbeitet
Bambuddys WLED-Spulensuch-Konfiguration
(`GET/PUT /api/v1/inventory/wled-search/config`, gespeichert unter Bambuddys Einstellungs-
schlüssel `wled_spool_search_config`) und die optionale `wled_config` jedes Lagerorts:

- Spulensuche aktivieren/deaktivieren und Helligkeit, Hervorhebungsfarbe und
  Spulenfarbe wählen (eine Farbe pro Spule; mehrere passende Spulen an einem Lagerort
  verwenden die Hervorhebungsfarbe). Auf der vollständigen Touch-Konsole finden sich dieselben globalen
  Optionen unter **Settings → Features** (WLED search, WLED brightness,
  WLED color und Spool color), geladen aus Bambuddy und dorthin gespeichert.
- Pro Lagerort (aus Bambuddy mit seinem vollständigen verschachtelten Pfad aufgelistet, z. B.
  `Billy-01 / Row 1 Col 1`): WLED-Basis-URL, Segment-ID (0–31), erste LED
  (0–1199) und LED-Anzahl (1–1200; erste + Anzahl ≤ 1200). Speichern über
  `PATCH /api/v1/inventory/locations/{id}` oder WLED-Einstellungen mit
  **WLED entfernen** löschen. **Testen** ruft
  `POST /api/v1/inventory/wled-search/test-connection` auf und zeigt WLED-Name,
  Version, LED-Anzahl und Segmente.
- **Von Bambuddy laden** / **Neu laden** aktualisieren die globale Konfiguration und
  die Lagerorte; **WLED-Konfiguration speichern** speichert die globalen
  Optionen. Dieselben Einstellungen sind in Bambuddy unter **Settings → WLED
  → Spool search highlighting** und im Lagerort-Editor verfügbar.
- Der Zustand wird in `/api/status` bereitgestellt (`wled_config`, `wled_test`,
  `storage_locations[].wled_config`, `location_wled_saving`,
  `location_wled_error`); Aktionen sind `/api/actions/wled-search`,
  `/api/actions/wled-config`, `/api/actions/wled-config-load`,
  `/api/actions/wled-test-connection`, `/api/actions/locations-load` und
  `/api/actions/location-wled`.

Die frühere BambuTagger-BuddySearch-Weiterleitung (Geräte-Hostliste, mDNS-
Erkennung und per NVS übertragene Regalkonfiguration) wurde entfernt; vorhandene NVS-
Schlüssel werden einfach ignoriert.

---

## Konsole auswählen

| | [WT32-SC01 Plus](docs/console-wt32sc01.md) | [Panda Touch](docs/console-pandatouch.md) | [Sunton ESP32-8048S043](docs/console-esp32-8048s043.md) | [Sunton ESP32-8048S070](docs/console-esp32-8048s070.md) | [Lite](docs/console-lite.md) |
| --- | --- | --- | --- | --- | --- |
| Display | 3,5″, 480×320 | 5″, 800×480 | 4,3″, 800×480 | 7,0″, 800×480 | 1,47″, 172×320 (Waveshare ESP32-S3-Touch-LCD-1.47) |
| NFC integriert | ✅ PN532 über SPI | ✅ PN532 über I²C | ✅ PN532 über I²C | ✅ PN532 über I²C | ✅ PN532 über I²C |
| Waage | ✅ HX711 | ✅ NAU7802 über I²C | ✅ NAU7802 über I²C | ✅ NAU7802 über I²C | ✅ NAU7802 über I²C |
| Lautsprecher integriert | ✅ | ❌ | ❌ | ✅ | ❌ |
| 3D-gedrucktes Gehäuse | [SpoolEase](https://github.com/VID-PRO/BambuTagger-SpoolBuddy/blob/main/3DPrints/BambuTagger-SpoolBuddy-Ease.3mf) | [PandaTouch](https://github.com/VID-PRO/BambuTagger-SpoolBuddy/blob/main/3DPrints/BambuTagger-SpoolBuddy.3mf) | — | — | — |
| Warum wählen | Voller Funktionsumfang, kompaktere Bauform | Größerer Bildschirm, ein eigenständiges Board, weniger Verkabelung | Günstiges, weit verbreitetes 800×480-Board; NFC an den freien microSD-/Header-Pins | Größerer 7″-Bildschirm auf demselben günstigen Sunton-RGB-Board mit 800×480; integrierter Lautsprecher sowie NFC/Waage an den Header-Pins | Winzig und günstig; Scannen, Laden und Quick Weight mit fast keinem Antippen. Keine Spulenverwaltung auf dem Gerät |

Der WT32-SC01 Plus, Panda Touch und Sunton ESP32-8048S043/ESP32-8048S070 laufen
mit der identischen Tab-Oberfläche — nur die Hardware-Pinbelegung unterscheidet sich. Die Lite läuft mit einer
kompakten Ein-Bildschirm-Oberfläche auf derselben Firmware-Logik. Welche Sie auch
wählen, Sie können später eine [Scale](docs/scale.md) für automatisches Wiegen hinzufügen — sie
bringt auch einen eigenen NFC-Leser mit und kann mehrere Konsolen gleichzeitig versorgen.

## Display-Screenshots

Screenshots der Konsolen-Displays im Einsatz (800×480 auf dem Panda Touch und 480×320 auf dem WT32-SC01 Plus, Demo-Daten).

<table>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-ams.png"><img src="docs/images/ui/full/pandatouch-ams.png" alt="Panda-Touch-AMS-Ansicht mit geladenen Spulen, Material, Farbe und Restfilament" width="380"></a><br>
      <sub><b>Panda Touch · AMS</b> &ndash; 800×480-Übersicht aller AMS-Fächer mit Material, Farbe und Restfilament</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-inventory.png"><img src="docs/images/ui/full/pandatouch-inventory.png" alt="Panda-Touch-Inventaransicht mit Suche, Materialfiltern, Spulenkarten und Lagerorten" width="380"></a><br>
      <sub><b>Panda Touch · Inventar</b> &ndash; durchsuchbares Spulenraster mit Materialfiltern, Restfilament und Lagerorten</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-nfc-spool.png"><img src="docs/images/ui/full/pandatouch-nfc-spool.png" alt="Panda-Touch-NFC-Spulenansicht mit gescannter Spule, Schnellwaage, Etikett drucken und Fertig" width="380"></a><br>
      <sub><b>Panda Touch · NFC-Spule</b> &ndash; gescannte Spule zum Laden, Wiegen oder Bedrucken</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/pandatouch-write.png"><img src="docs/images/ui/full/pandatouch-write.png" alt="Panda-Touch-Schreibmenü mit den Reitern Bestehende Spule, Neue Spule und Tag ersetzen" width="380"></a><br>
      <sub><b>Panda Touch · Tag schreiben</b> &ndash; Reiter für bestehende Spule, neue Spule und Tag ersetzen</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/ams.png"><img src="docs/images/ui/full/ams.png" alt="WT32-SC01-Plus-AMS-Ansicht mit Spulenkarten und Restfilament bei 480x320" width="380"></a><br>
      <sub><b>WT32-SC01 Plus · AMS</b> &ndash; kompakte AMS-Übersicht bei 480×320</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/nfc-spool.png"><img src="docs/images/ui/full/nfc-spool.png" alt="WT32-SC01-Plus-NFC-Spulenansicht mit Schnellwaage, Etikett drucken und Fertig bei 480x320" width="380"></a><br>
      <sub><b>WT32-SC01 Plus · NFC-Spule</b> &ndash; gescannte Spule mit Schnellaktionen bei 480×320</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/images/ui/full/quick-weight.png"><img src="docs/images/ui/full/quick-weight.png" alt="WT32-SC01-Plus-Schnellwaagen-Bildschirm mit Spule und Gewicht bei 480x320" width="380"></a><br>
      <sub><b>WT32-SC01 Plus · Schnellwaage</b> &ndash; Wiegeansicht bei 480×320</sub>
    </td>
  </tr>
</table>

Die Aufnahmen zeigen die Konsolen-Oberfläche auf dem Gerät mit Demo-Daten.

---

## Loslegen

1. [Bambuddy](https://github.com/maziggy/bambuddy) zum Laufen bringen und einen
   API-Schlüssel aus dessen Geräteeinstellungen holen.
2. Oben eine Konsole wählen und ihre Seite für Teileliste, Verdrahtung und
   Gehäuseoptionen öffnen.
3. Der [Einrichtungs- und Flash-Anleitung](docs/setup.md) folgen — ESPHome installieren,
   die eine Konfigurationsdatei für Ihr Gerät holen, Ihre WiFi-/Bambuddy-Daten eintragen
   und flashen. Kein Klonen nötig; die Konfiguration holt sich alles andere selbst.
4. Optional: ebenfalls eine [Scale](docs/scale.md) bauen, für automatisches
   Spulenwiegen.

---

## Web-Oberfläche

Jede Gerätekonfiguration enthält außerdem eine moderne Web-Oberfläche (gleiches Design wie
BambuTagger-Knomi/Status), die auf Port 80 unter `http://<esphome name>.local`
(Standard `http://bambutagger-spoolbuddy.local`) oder der IP des Geräts angeboten wird – im Hotspot-
Modus zusammen mit dem Captive Portal.

<table>
  <tr>
    <td align="center" colspan="2">
      <a href="docs/screenshots/overview.png"><img src="docs/screenshots/overview.png" alt="BambuTagger SpoolBuddy Web-Oberfläche – Übersicht im Demo-Modus: Backend-, Drucker-, NFC- und Waagen-Zustand, Live-Gewicht, aktuelle Spule und Schnellaktionen" width="640"></a><br>
      <sub><b>Web-UI-Übersicht</b> — Live-Status von Backend/Drucker/NFC/Waage, Waagengewicht und aktuelle Spule (Demo-Modus). <a href="docs/web-ui.md">Weitere Screens und Details.</a></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/printer.png"><img src="docs/screenshots/printer.png" alt="Drucker-Seite mit Telemetrie des gewählten Druckers, AMS-Fächern und Schaltern für Smart Plugs" width="380"></a><br>
      <sub><b>Drucker &amp; AMS</b> — Drucker-Telemetrie, AMS-Fächer und Schalter für Smart Plugs</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/inventory.png"><img src="docs/screenshots/inventory.png" alt="Inventory-Seite mit aktiven Spulen, Restfilament, Tag-Aktionen und Lagerorten" width="380"></a><br>
      <sub><b>Inventory</b> — aktive Spulen, Restfilament, Tag-Aktionen und Lagerorte</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/network.png"><img src="docs/screenshots/network.png" alt="Netzwerk-Seite mit WiFi-Status, Zugangsdaten und Hotspot-Informationen" width="380"></a><br>
      <sub><b>Netzwerk</b> — WiFi-Status, Zugangsdaten und Hotspot-/Captive-Portal-Infos</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/system.png"><img src="docs/screenshots/system.png" alt="System-Seite mit Geräte- und Firmware-Infos, Speichernutzung, Status des aktiven Tag-Schreibens und Neustart" width="380"></a><br>
      <sub><b>System</b> — Geräte-/Firmware-Infos, Speichernutzung, Tag-Schreibstatus und Neustart</sub>
    </td>
  </tr>
</table>

Die Screenshots stammen aus dem eingebauten Demo-Modus (`?demo=1`) der eingebetteten Web-Oberfläche.

| Seite | Beschreibung |
| --- | --- |
| **Übersicht** | Zustand von Backend/Drucker/NFC/Waage, Live-Gewicht mit Tara & Kalibrierung, aktueller NFC-Tag/aktuelle Spule mit Verknüpfen/Erstellen/Schreiben/Trennen-Aktionen, Hinweise zum Leeren der Platte & Archivieren |
| **Drucker** | Telemetrie des gewählten Druckers, AMS-Einheiten/Fächer mit Spule zuweisen/entfernen, Schalter für Smart Plugs |
| **Inventar** | Aktive Spulen mit Restfilament, Tag schreiben / wiegen / **Etikett drucken** / Tag trennen / archivieren, Formular für neue Spule, Lagerorte mit Tag-Verknüpfung; Suchtreffer beleuchten die WLED-Bereiche ihrer Lagerorte über Bambuddys WLED-Spulensuche |
| **Lagerorte** | Bambuddy-WLED-Spulensuch-Konfiguration: LED-Erscheinungsbild und WLED-Bereiche pro Lagerort (URL, Segment, erste LED, LED-Anzahl) mit Verbindungstest; Lagerorte mit vollständigem Pfad; aus Bambuddy laden und dorthin speichern |
| **Netzwerk** | WiFi-Status und Zugangsdaten, Hotspot-/Captive-Portal-Infos |
| **System** | Geräte-/Firmware-Infos, Speicher, Status des aktiven Tag-Schreibens, Bambuddy-Einstellungen, Zeitzone, Etikettendrucker-Einstellungen (IP/Host Standard `0.0.0.0`, Medienbreite, Vorlage inkl. **Roll (Labelprinter-Band)** mit Etikettenlänge 20–200 mm / Standard 30 mm, Bambuddy-Einzel-Etikettvorlagen und Etikettenfelder), GitHub-Release- & lokales OTA-Update (Status und Fortschritt auf dem Konsolen-Display), Neustart |

Die UI-Quellen liegen in `web/` (React + Vite) und werden als gzip-komprimierte
Assets von `scripts/embed_web_spoolbuddy.py` in
`components/spoolbuddy_web/web_assets.*` eingebettet. Die Komponente registriert einen
`AsyncWebHandler` auf ESPHomes gemeinsamem Webserver und führt alle API-Anfragen
in der ESPHome-Hauptschleife aus, sodass sie nie den `bambuddy_api`-Zustand aus der
HTTP-Aufgabe berührt. Die JSON-API liegt unter `/api/*` (z. B. `/api/status`,
`/api/inventory`, `/api/actions/tare`, `/api/actions/tag-write`).

Die Web-Oberfläche wird von den echten Geräte-Einstiegspunkten über
`espoolbuddy/web_ui.yaml` eingebunden; die Host-Simulator-Konfigurationen enthalten sie nicht. Wenn kein
Gerät antwortet, startet die gehostete Oberfläche im Demo-Modus (`?demo=1` erzwingt ihn).

---

## Im Alltag verwenden

Einen Tag scannen, die Spule laden, zusehen, wie sie in Bambuddy zugewiesen wird — das meiste
funktioniert einfach, ohne dass Sie darüber nachdenken müssen.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/ui/full/ams-slot.png" alt="AMS-Fach-Detail-Popup: Spulenmarke und -material, Farbe, Temperaturbereich, AMS und Fach, Restgewicht sowie Schaltflächen Print Label und Clear Assignment" width="380"><br>
      <sub><b>AMS-Fach</b> — ein Fach antippen für die Details seiner Spule</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/ui/full/nfc-spool.png" alt="Start-Scan-Ablauf nach dem Scannen eines Tags: Spulenname, Farbe, Restgewicht und Aktionen" width="380"><br>
      <sub><b>NFC</b> — gescannte Spule, bereit zum Laden ins AMS</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/ui/full/nfc-unlinked.png" alt="Start-Scan-Ablauf für einen Tag, der keiner Spule zugeordnet ist, mit Schaltflächen Add to Inventory und Assign Spool" width="380"><br>
      <sub><b>Unbekannter Tag</b> — ins Inventar aufnehmen oder eine vorhandene Spule verknüpfen</sub>
    </td>
    <td align="center">
      <img src="docs/images/ui/full/quick-settings.png" alt="Schnelleinstellungs-Drawer mit Kacheln für Smart-Plug-Strom und Drucker" width="380"><br>
      <sub><b>Schnelleinstellungen</b> — nach unten wischen für Steckdose und Drucker</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/images/ui/lite/nfc-spool.png" alt="Lite-Konsole: Gewicht, gescannte PLA Silk Gold-Spule mit Countdown für 'Insert into AMS' und Schaltfläche Quick Weight" width="172">
      <img src="docs/images/ui/lite/assigned.png" alt="Lite-Konsole: Spule bestätigt als in AMS-A, Fach 4 geladen" width="172">
      <img src="docs/images/ui/lite/settings.png" alt="Lite-Konsoleneinstellungen: Kacheln für Drucker und Strom, Tara, Kalibrieren, Helligkeit, Ruhezustand" width="172"><br>
      <sub><b><a href="docs/console-lite.md">Lite-Konsole</a></b> — derselbe Scan-, Lade- und Wiegablauf auf einem 1,47″-Display</sub>
    </td>
  </tr>
</table>

Siehe
**[Das Gerät verwenden](docs/usage.md)** für die vollständige Einführung: automatische Zuweisung,
nicht verknüpfte Tags, Wiegen, Tags schreiben, Ruheverhalten und die Bedeutung der Status-
LEDs.

In der vollständigen Konsolen-Oberfläche fragt ein Tag-Schreibvorgang zuerst, ob **1 Tag** oder **2 Tags**
geschrieben werden sollen, und bietet nach Erfolg **Print Label** / **No** an. Ein aus der
Web-Oberfläche gestartetes Firmware-Update wird auf dem Konsolen-Display mit
Status und Fortschrittsbalken angezeigt (und weckt den Bildschirm, während es läuft).

---

## Weitere Dokumentation

- **[Web-Oberfläche](docs/web-ui.md)** — Screenshots und Details Seite für Seite für die eingebettete Web-Oberfläche
- **[BambuTagger - SpoolBuddy vs. SpoolBuddy](docs/comparison.md)** — wie sich dies
  mit dem offiziellen Raspberry-Pi-Client vergleicht, Funktion für Funktion und bei den Kosten
- **[Einrichtung & Flashen](docs/setup.md)** — ESPHome installieren, Secrets, erstes
  Flashen, OTA-Updates (mit Status/Fortschritt auf dem Display)
- **[Eingebaute Wägezelle](docs/console-builtin-scale.md)** – optional:
  ein Gehäuse auf [SpoolmanScale-Hardware](docs/console-builtin-scale.md#spoolmanscale-hardware-nau7802)
  oder der [SpoolEase Duo HX711-Verdrahtung](docs/console-builtin-scale.md#spoolese-duo-wiring-hx711);
  Hinweise zu handverdrahtetem HX711 finden sich auf derselben Seite
- **[Etikettendrucker](docs/label-printer.md)** – optional: Spulenetiketten
  auf einem Brother QL im Netzwerk drucken (TCP 9100, direkt oder über eine
  BambuTagger-LabelBuddy-Brücke; andere Druckerpakete sind in den
  Docs beschrieben), vom Spulenbildschirm, einem AMS-Fach, der Schaltfläche **Etikett drucken**
  in der Web-Oberfläche im Inventar oder direkt nach einem vollständigen Konsolen-Tag-Schreibvorgang. Die
  Vorlage (Bambuddys **Roll (Labelprinter-Band)** mit einstellbarer Etikettenlänge
  20–200 mm, Standard 30 mm, oder Bambuddys feste Einzel-Etikettvorlagen), Etikettenfelder, IP-Adresse/Hostname
  (Standard `0.0.0.0`), Medienbreite (Standard `38` mm) und Druckerauswahl sind zur Laufzeit in
  der Web-Oberfläche unter **System → Labelprinter** und auf der vollständigen Touch-Konsole
  unter **Settings → System → Label printer** konfigurierbar; die Werte werden im
  Flash gespeichert und überschreiben die YAML-Standardwerte
- **[Konfigurationsreferenz](docs/configuration.md)** — jede Einstellmöglichkeit,
  was sie bewirkt und ihr Standardwert
- **[API-Referenz](docs/api-reference.md)** — die Bambuddy-Endpunkte, die diese
  Firmware aufruft, für alle, die an der Backend-Seite arbeiten
- **[Fehlerbehebung](docs/troubleshooting.md)** — Lösungen für die häufigsten
  Stolpersteine
- **[Entwicklung / Repo-Aufbau](docs/development.md)** — für alle, die im
  Code stöbern möchten

---

## Danksagungen & verwandte Projekte

Dieses Projekt steht auf den Schultern dreier anderer Open-Source-Projekte:

- **[Bambuddy](https://github.com/maziggy/bambuddy)** von
  [maziggy](https://github.com/maziggy) — der Backend-Server, mit dem diese Firmware
  spricht. Er verwaltet Ihr Spuleninventar, das Abfragen von Bambu-Lab-Drucker/AMS
  und den ursprünglichen Raspberry-Pi-SpoolBuddy-Client, den diese Firmware
  neu implementiert. **Sie benötigen eine laufende Bambuddy-Instanz, bevor ein
  BambuTagger - SpoolBuddy-Gerät nützlich ist** — siehe dessen Repo für die Einrichtung.
- **[ESPoolBuddy](https://github.com/CSchlipp/espoolbuddy)** von
  [CSchlipp](https://github.com/CSchlipp) — der ursprüngliche ESP32/ESPHome-
  SpoolBuddy-Client, auf dem BambuTagger - SpoolBuddy basiert.
- **[SpoolEase](https://github.com/yanshay/SpoolEase)** von
  [yanshay](https://github.com/yanshay) ([spoolease.io](https://www.spoolease.io/))
  — das Hardware-Design, um das die WT32-SC01-Plus-Konsole herum gebaut ist. Die
  Konsolen-/Waagen-Verdrahtung und das Zwei-Geräte-Konzept basieren auf SpoolEase' 
  hervorragendem [Hardware-Build-Guide](https://docs.spoolease.io/docs/build-setup/console-build)
  und Gehäusedesigns auf [MakerWorld](https://makerworld.com/en/models/1138678-spoolease-console-nfc-rfid-filament-management).
  BambuTagger - SpoolBuddy verwendet diese Hardware, ist aber eine von Grund auf entwickelte ESPHome-Firmware,
  die die Bambuddy-API spricht — es ist nicht SpoolEase' Firmware und steht in keiner
  Verbindung zum SpoolEase-Projekt und wird von diesem nicht unterstützt.

Wenn Sie bereits Bambuddy betreiben, vielleicht sogar SpoolEase-Hardware zur
Hand haben und eine dedizierte NFC-Konsole/Waage dafür möchten, sind Sie hier
richtig.

---

## Lizenz & Haftungsausschluss

**AGPL-3.0** (GNU Affero General Public License v3.0) — siehe [LICENSE](LICENSE).

Dieses Projekt wird ausschließlich zu Informations- und Bildungszwecken bereitgestellt.
Mit der Nutzung akzeptieren Sie Folgendes:

- **Nutzung auf eigenes Risiko** — Sie sind allein verantwortlich für Ihre Sicherheit und
  den ordnungsgemäßen Umgang mit allen elektrischen Komponenten.
- **Keine Haftung** — Ich hafte nicht für Schäden, Verletzungen oder Verluste,
  die aus der Nutzung oder dem Missbrauch der bereitgestellten Informationen und Dateien entstehen.
- **Keine Gewährleistung** — Dies wurde auf meiner eigenen Werkbank getestet, aber es gibt
  keine Garantie, dass es in Ihrer Umgebung fehlerfrei funktioniert, angesichts von Unterschieden
  bei Komponentenqualität und Löt-/Montagegeschick.

---

## Dieses Projekt unterstützen

Wenn BambuTagger - SpoolBuddy Ihnen den Weg zum Baumarkt oder einen Abend
beim Sortieren von Spulen erspart hat, erwägen Sie, [dem Repo einen Stern zu geben](https://github.com/VID-PRO/BambuTagger-SpoolBuddy) —
das hilft anderen, es zu finden — oder die laufende Entwicklung über
[Ko-fi](https://ko-fi.com/bambutagger) zu unterstützen. Jede dieser Möglichkeiten ist willkommen, keine wird erwartet.

---

<p align="center">
  <sub>Mit ♥ für die 3D-Druck-Community gebaut · <a href="https://www.bambutagger.de">bambutagger.de</a> · <a href="https://ko-fi.com/bambutagger">Support on Ko-fi</a></sub>
</p>
