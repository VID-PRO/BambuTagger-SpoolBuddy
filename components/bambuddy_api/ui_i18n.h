#pragma once

// Central DE/EN language state and display-text dictionary shared by the
// SpoolBuddy web UI backend (components/spoolbuddy_web) and the LVGL display
// lambdas in espoolbuddy/*.yaml.
//
// Persistence lives in the spoolbuddy_web component (NVS namespace
// "spoolbuddy", key "language", default "de"). The web component calls
// set_english() whenever the language is loaded or changed via /api/language.
// The display lambdas call localize() from a periodic LVGL tree walk, so a
// language change made in the web UI is reflected on the display within one
// UI tick without rebuilding the firmware.

#include <cstddef>
#include <cstring>

namespace esphome {
namespace bambuddy_api {
namespace ui_i18n {

// One shared flag across all translation units (C++17 inline static local).
inline bool &english_flag() {
  static bool english = false;  // default: German (matches NVS default "de")
  return english;
}

inline void set_english(bool english) { english_flag() = english; }
inline bool is_english() { return english_flag(); }

// Inline two-language helper for dynamic display strings: tr("Deutsch", "English").
inline const char *tr(const char *de, const char *en) { return is_english() ? en : de; }

struct DisplayPair {
  const char *en;
  const char *de;
};

// English baseline texts used by the LVGL display and their German
// counterparts. Kept intentionally small: covers navigation, Home screen,
// Settings rows, popups, status lines and the Lite console's key labels.
inline const DisplayPair *display_pairs(size_t &count) {
  static const DisplayPair kPairs[] = {
      // Navigation / header / status
      {"Home", "Start"},
      {"Printer", "Drucker"},
      {"AMS", "AMS"},
      {"Write", "Schreiben"},
      {"Inventory", "Inventar"},
      {"Scale", "Waage"},
      {"Settings", "Einstellungen"},
      {"System Ready", "System bereit"},
      {"SpoolBuddy is offline", "SpoolBuddy ist offline"},
      {"No printer selected", "Kein Drucker gewählt"},
      {"Select Printer", "Drucker wählen"},
      {"Select printer", "Drucker wählen"},
      {"No printers", "Keine Drucker"},
      {"No printers in Bambuddy", "Keine Drucker in Bambuddy"},
      {"Printer disconnected", "Drucker getrennt"},
      {"Connected", "Verbunden"},
      {"Connected to Bambuddy", "Mit Bambuddy verbunden"},
      {"Connecting to Bambuddy...", "Verbinde mit Bambuddy..."},
      {"Connection failed - check URL and API key", "Verbindung fehlgeschlagen – URL und API-Key prüfen"},
      {"Couldn't reach Bambuddy", "Bambuddy nicht erreichbar"},
      {"Asking Bambuddy...", "Frage Bambuddy..."},
      {"Loading...", "Lädt..."},
      {"Loading from Bambuddy...", "Lade von Bambuddy..."},
      {"Loading spool...", "Lade Spule..."},
      {"Looking up...", "Suche..."},
      {"Saved - reconnecting...", "Gespeichert – verbinde neu..."},
      {"Saving...", "Speichere..."},

      // Home / scale / NFC
      {"WEIGHT", "GEWICHT"},
      {"TARE", "TARIEREN"},
      {"CALIBRATE", "KALIBRIEREN"},
      {"Calibrate", "Kalibrieren"},
      {"Calibrate scale", "Waage kalibrieren"},
      {"Calibrate Scale", "Waage kalibrieren"},
      {"No scale connected", "Keine Waage verbunden"},
      {"Scale: no reading", "Waage: kein Messwert"},
      {"Stable", "Stabil"},
      {"Settling", "Beruhigt sich"},
      {"Quick Weight", "Schnellgewicht"},
      {"Update Spool Weight", "Spulengewicht aktualisieren"},
      {"Update", "Aktualisieren"},
      {"Spool", "Spule"},
      {"Spool Empty", "Spule leer"},
      {"Place spool tag\non reader", "Spool-Tag\nauf Leser legen"},
      {"Place spool tag on reader", "Spool-Tag auf Leser legen"},
      {"Place an NTAG on the reader", "NTAG auf den Leser legen"},
      {"Place NTAG on the scale", "NTAG auf die Waage legen"},
      {"Waiting for tag...", "Warte auf Tag..."},
      {"Tag detected", "Tag erkannt"},
      {"Tag detected - ready to write", "Tag erkannt – bereit zum Schreiben"},
      {"Tag", "Tag"},
      {"Tag ", "Tag "},
      {"No tag", "Kein Tag"},
      {"New generic NFC Tag discovered", "Neuer NFC-Tag erkannt"},
      {"New Bambu Lab Tag discovered", "Neuer Bambu-Lab-Tag erkannt"},
      {"New FilaMan tag discovered", "Neuer FilaMan-Tag erkannt"},
      {"New OpenSpool tag discovered", "Neuer OpenSpool-Tag erkannt"},
      {"New OpenTag3D discovered", "Neues OpenTag3D erkannt"},
      {"Identifying tag...", "Erkenne Tag..."},
      {"No filament info on tag", "Keine Filamentdaten auf Tag"},
      {"Already Linked", "Bereits verknüpft"},
      {"Linked", "Verknüpft"},
      {"Differs", "Weicht ab"},
      {"Matches spool", "Passt zur Spule"},
      {"Needs rewrite", "Neu schreiben nötig"},
      {"Older format", "Älteres Format"},
      {"Link", "Verknüpfen"},
      {"Link mode", "Verknüpfungsmodus"},
      {"Link tag to spool", "Tag mit Spule verknüpfen"},
      {"Unlink", "Trennen"},
      {"Unlink Tag", "Tag trennen"},
      {"Unlink + Erase", "Trennen + Löschen"},
      {"Unlink this tag from its spool?", "Tag von dieser Spule trennen?"},
      {"Unlink this tag from its storage location?", "Tag von diesem Lagerort trennen?"},
      {"Tag erased", "Tag gelöscht"},
      {"Tag not erased", "Tag nicht gelöscht"},
      {"Erasing tag", "Lösche Tag..."},

      // Inventory / write
      {"Add to Inventory", "Zum Inventar"},
      {"Search spools", "Spulen suchen"},
      {"Search spools...", "Spulen suchen..."},
      {"Search by material, color, brand...", "Suche nach Material, Farbe, Marke..."},
      {"All (", "Alle ("},
      {"No spools in inventory", "Keine Spulen im Inventar"},
      {"No spools match your filters", "Keine Spulen passen zu den Filtern"},
      {"No spools with tags", "Keine Spulen mit Tags"},
      {"No spools without tags", "Keine Spulen ohne Tags"},
      {"No storage locations found.", "Keine Lagerorte gefunden."},
      {"Assign", "Zuweisen"},
      {"Assign spool", "Spule zuweisen"},
      {"Assigned: ", "Zugewiesen: "},
      {"Clear", "Leeren"},
      {"Write Tag", "Tag schreiben"},
      {"Write spool to tag", "Spule auf Tag schreiben"},
      {"Write spool to tag again", "Spule erneut auf Tag schreiben"},
      {"Update Tag", "Tag aktualisieren"},
      {"Rewrite Tag", "Tag neu schreiben"},
      {"Overwrite Tag", "Tag überschreiben"},
      {"Overwrite", "Überschreiben"},
      {"Overwrite tag with spool", "Tag mit Spule überschreiben"},
      {"Rewrite tag with spool", "Tag mit Spule neu schreiben"},
      {"Update tag to newer format", "Tag auf neueres Format aktualisieren"},
      {"Overwrite the data on this tag?", "Daten auf diesem Tag überschreiben?"},
      {"Old tag will be unlinked. New tag will replace it.", "Alter Tag wird getrennt und durch den neuen ersetzt."},
      {"Hold the tag still", "Tag ruhig halten"},
      {"Starting write...", "Starte Schreiben..."},
      {"Writing tag...", "Schreibe Tag..."},
      {"Tag written", "Tag geschrieben"},
      {"Tag written successfully!", "Tag erfolgreich geschrieben!"},
      {"Tag write failed", "Tag-Schreiben fehlgeschlagen"},
      {"Tag not written", "Tag nicht geschrieben"},
      {"How many tags should be written?", "Wie viele Tags sollen geschrieben werden?"},
      {"Tag 1 written - place tag 2", "Tag 1 geschrieben – Tag 2 auflegen"},
      {"Place tag 1 of 2 on the reader", "Tag 1 von 2 auf den Leser legen"},
      {"Tag 2 of 2 - remove tag 1, place tag 2", "Tag 2 von 2 – Tag 1 entfernen, Tag 2 auflegen"},
      {"It's blank and can be used again.", "Er ist leer und kann wiederverwendet werden."},
      {"Print Label", "Etikett drucken"},
      {"Print a label for spool #", "Etikett für Spule # drucken"},
      {"Create Spool", "Spule anlegen"},
      {"New Spool", "Neue Spule"},
      {"Material", "Material"},
      {"Color", "Farbe"},
      {"Color Name", "Farbname"},
      {"Colour hex", "Farbe (Hex)"},
      {"Brand", "Marke"},
      {"Subtype", "Subtyp"},
      {"Weight (g)", "Gewicht (g)"},
      {"Simple", "Einfach"},
      {"Full", "Vollständig"},
      {"Invalid color (use #RRGGBB)", "Ungültige Farbe (nutze #RRGGBB)"},
      {"Unknown colour", "Unbekannte Farbe"},

      // Popups / confirmations
      {"Are you sure?", "Sicher?"},
      {"Cancel", "Abbrechen"},
      {"Done", "Fertig"},
      {"Close", "Schließen"},
      {"Discard", "Verwerfen"},
      {"Keep", "Behalten"},
      {"Archive", "Archivieren"},
      {"Archive this spool?", "Diese Spule archivieren?"},
      {"Try Again", "Erneut versuchen"},
      {"Confirm", "Bestätigen"},
      {"None", "Keine"},
      {"View", "Anzeigen"},
      {"Scan to Link", "Scannen zum Verknüpfen"},
      {"Done on known tag", "Fertig am bekannten Tag"},
      {"Heating hotend", "Heize Hotend"},
      {"Location tag: ...", "Lagerort-Tag: ..."},
      {"Select a printer from the top bar", "Drucker oben auswählen"},
      {"Untag Selected Spool", "Tag der gewählten Spule entfernen"},

      // Settings
      {"Label printer", "Etikettendrucker"},
      {"Brightness", "Helligkeit"},
      {"Sleep Settings", "Schlaf-Einstellungen"},
      {"Sleep", "Schlaf"},
      {"System", "System"},
      {"CLOSE", "SCHLIESSEN"},
      {"Dim after", "Dimmen nach"},
      {"Sleep after", "Schlafen nach"},
      {"NFC in sleep", "NFC im Schlaf"},
      {"WiFi in sleep", "WLAN im Schlaf"},
      {"Reboot", "Neustart"},
      {"WiFi", "WLAN"},
      {"Network", "Netzwerk"},
      {"Password", "Passwort"},
      {"Hostname", "Hostname"},
      {"Networks", "Netzwerke"},
      {"Tap SCAN to search for WiFi networks", "SCAN tippen, um WLANs zu suchen"},
      {"Scanning for WiFi networks...", "Suche WLAN-Netze..."},
      {"Enter a WiFi name (1-32 characters)", "WLAN-Namen eingeben (1-32 Zeichen)"},
      {"WiFi name", "WLAN-Name"},
      {"WiFi password", "WLAN-Passwort"},
      {"WiFi password is too long (max 64)", "WLAN-Passwort zu lang (max. 64)"},
      {"WiFi component not available", "WLAN nicht verfügbar"},
      {"Hotspot mode active - enter WiFi name and password, then save", "Hotspot aktiv – WLAN-Name und Passwort eingeben, dann speichern"},
      {"Not connected - enter WiFi name and password, then save", "Nicht verbunden – WLAN-Name und Passwort eingeben, dann speichern"},
      {"Hostname saved", "Hostname gespeichert"},
      {"Bambuddy", "Bambuddy"},
      {"Server", "Server"},
      {"API key", "API-Schlüssel"},
      {"Bambuddy API key", "Bambuddy-API-Schlüssel"},
      {"Features", "Funktionen"},
      {"Sound", "Ton"},
      {"Clear Location on AMS Load", "Lagerort bei AMS-Laden leeren"},
      {"Clear Location on AMS Load: Off/On", "Lagerort bei AMS-Laden leeren: Aus/Ein"},
      {"Require plate-clear confirmation", "Druckplatte-frei bestätigen"},
      {"WLED search", "WLED-Suche"},
      {"WLED brightness", "WLED-Helligkeit"},
      {"WLED color", "WLED-Farbe"},
      {"Spool color", "Spulenfarbe"},
      {"Storage Locations", "Lagerorte"},
      {"Smart Plugs", "Steckdosen"},
      {"No smart plugs found.", "Keine Steckdosen gefunden."},
      {"Never", "Nie"},
      {"On", "Ein"},
      {"Off", "Aus"},
      {"Load", "Laden"},
      {"Loaded", "Geladen"},
      {"Not loaded", "Nicht geladen"},
      {"Empty", "Leer"},
      {"Export", "Export"},
      {"External spool", "Externes Fach"},
      {"Ambient", "Umgebung"},
      {"Firmware Update", "Firmware-Update"},
      {"Updating firmware...", "Aktualisiere Firmware..."},
      {"Update complete", "Update abgeschlossen"},
      {"Update failed", "Update fehlgeschlagen"},
      {"Quick Settings", "Schnelleinstellungen"},
      {"Clear build plate", "Druckplatte frei"},
      {"Build Plate Clear", "Druckplatte frei"},
      {"Please confirm that the build plate has been cleared.", "Bitte bestätigen, dass die Druckplatte frei ist."},
      {"Power state", "Energiezustand"},
      {"Awake", "Wach"},
      {"Dim", "Gedimmt"},

      // ====== keep unique keys above; misc runtime statuses ======
      {"Idle", "Leerlauf"},
      {"Preparing", "Vorbereiten"},
      {"Printing", "Druckt"},
      {"Paused", "Pausiert"},
      {"Finished", "Fertig"},
      {"Failed", "Fehlgeschlagen"},
      {"Offline", "Offline"},
      {"Not connected", "Nicht verbunden"},
      {"Ext-L", "Ext-L"},
      {"Ext-R", "Ext-R"},
      {"Skip", "Überspringen"},
      {"Back", "Zurück"},
      {"Next", "Weiter"},
      {"Save", "Speichern"},
      {"Edit", "Bearbeiten"},
      {"Delete", "Löschen"},
      {"Refresh", "Aktualisieren"},
      {"Retry", "Erneut versuchen"},
      {"Error", "Fehler"},
      {"Warning", "Warnung"},
  };
  count = sizeof(kPairs) / sizeof(kPairs[0]);
  return kPairs;
}

// Returns the localized variant of a display text: if `text` matches either
// language side of a dictionary pair, the string for the current language is
// returned. Unknown texts are returned unchanged. Idempotent.
inline const char *localize(const char *text) {
  if (text == nullptr || text[0] == '\0') return text;
  size_t count = 0;
  const DisplayPair *pairs = display_pairs(count);
  const bool en = is_english();
  for (size_t i = 0; i < count; i++) {
    if (std::strcmp(text, pairs[i].en) == 0 || std::strcmp(text, pairs[i].de) == 0) {
      return en ? pairs[i].en : pairs[i].de;
    }
  }
  return text;
}

}  // namespace ui_i18n
}  // namespace bambuddy_api
}  // namespace esphome
