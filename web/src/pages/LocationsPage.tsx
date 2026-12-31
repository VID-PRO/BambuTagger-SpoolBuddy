import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Lightbulb, Loader2, MapPin, RefreshCw, Save, Trash2, XCircle } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, Slider, TextField, Toggle } from '../components/ui';
import { useSpoolBuddy } from '../lib/store';
import type { LocationWledConfig, StorageLocation } from '../lib/types';

const DEFAULT_COLOR = '#00E676';
const MAX_LEDS = 1200;

function validWledUrl(raw: string): string | null {
  const url = raw.trim();
  if (!url) return 'Bitte eine WLED-URL angeben.';
  if (url.length > 500) return 'Die WLED-URL darf maximal 500 Zeichen lang sein.';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Ungültige WLED-URL.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'WLED-URL muss http:// oder https:// verwenden.';
  }
  if (parsed.username || parsed.password) {
    return 'WLED-URL darf keine Zugangsdaten enthalten.';
  }
  return null;
}

function locationSummary(loc: StorageLocation): string {
  const wc = loc.wled_config;
  if (!wc) return 'Keine WLED-Markierung';
  return `Segment ${wc.segment} · LED ${wc.first_led}–${wc.first_led + wc.led_count - 1} (${wc.led_count})`;
}

function LocationWledEditor({ location }: { location: StorageLocation }) {
  const k = useSpoolBuddy();
  const saving = Boolean(k.status?.location_wled_saving);
  const displayName = location.path || location.name;
  const serverKey = JSON.stringify(location.wled_config ?? null);
  const [url, setUrl] = useState('');
  const [segment, setSegment] = useState('0');
  const [firstLed, setFirstLed] = useState('0');
  const [ledCount, setLedCount] = useState('2');

  useEffect(() => {
    const wc = location.wled_config;
    setUrl(wc?.url ?? '');
    setSegment(String(wc?.segment ?? 0));
    setFirstLed(String(wc?.first_led ?? 0));
    setLedCount(String(wc?.led_count ?? 2));
    // Reset the draft only when the saved configuration actually changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  const segmentNum = Number(segment);
  const firstNum = Number(firstLed);
  const countNum = Number(ledCount);

  const error = useMemo(() => {
    const urlError = validWledUrl(url);
    if (urlError) return urlError;
    if (!Number.isInteger(segmentNum) || segmentNum < 0 || segmentNum > 31) {
      return 'Segment muss zwischen 0 und 31 liegen.';
    }
    if (!Number.isInteger(firstNum) || firstNum < 0 || firstNum >= MAX_LEDS) {
      return 'Erster LED muss zwischen 0 und 1199 liegen.';
    }
    if (!Number.isInteger(countNum) || countNum < 1 || countNum > MAX_LEDS) {
      return 'LED-Anzahl muss zwischen 1 und 1200 liegen.';
    }
    if (firstNum + countNum > MAX_LEDS) {
      return `Erster LED + Anzahl LEDs darf maximal ${MAX_LEDS} ergeben.`;
    }
    return null;
  }, [url, segmentNum, firstNum, countNum]);

  const testUrl = url.trim();
  const test = k.status?.wled_test;
  const matchesTest = Boolean(testUrl) && test?.url === testUrl;
  const testing = Boolean(matchesTest && test?.running);
  const testDone = Boolean(matchesTest && test?.done && !test?.running);

  const save = async () => {
    if (error) {
      k.toast(error, 'error');
      return;
    }
    const wled_config: LocationWledConfig = {
      url: testUrl.replace(/\/+$/, ''),
      segment: segmentNum,
      first_led: firstNum,
      led_count: countNum,
    };
    await k.act(
      '/api/actions/location-wled',
      { location_id: location.id, wled_config },
      `WLED-Einstellungen für ${displayName} gespeichert`,
    );
  };

  const clear = async () => {
    if (!confirm(`WLED-Einstellungen für „${displayName}“ entfernen?`)) return;
    await k.act(
      '/api/actions/location-wled',
      { location_id: location.id, wled_config: null },
      `WLED-Einstellungen für ${displayName} entfernt`,
    );
  };

  const testConnection = async () => {
    if (!testUrl) return;
    await k.act('/api/actions/wled-test-connection', { url: testUrl }, 'WLED-Verbindungstest gestartet');
  };

  const hasConfig = Boolean(location.wled_config);

  return (
    <div className={`loc-shelf ${hasConfig ? 'is-enabled' : ''}`}>
      <div className="loc-shelf-head">
        <div className="loc-shelf-check">
          <Lightbulb size={15} />
          <span>
            <strong>{displayName}</strong>
            {location.identifier ? <> · Tag <code className="mono">{location.identifier}</code></> : null}
          </span>
        </div>
        <div className="loc-shelf-meta">
          <span className="loc-shelf-summary">{locationSummary(location)}</span>
          {hasConfig ? <Badge tone="accent" dot>WLED</Badge> : <Badge tone="muted" dot>Kein WLED</Badge>}
        </div>
      </div>

      <div className="loc-shelf-fields">
        <div className="field loc-shelf-url">
          <label className="field-label" htmlFor={`wled-url-${location.id}`}>
            WLED-URL
          </label>
          <div className="loc-url-row">
            <input
              id={`wled-url-${location.id}`}
              className="input"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://192.168.1.50"
              autoComplete="off"
              spellCheck={false}
            />
            <Button
              variant="outline"
              size="sm"
              icon={testing ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
              loading={testing}
              disabled={!testUrl || testing || saving}
              onClick={() => void testConnection()}
            >
              Testen
            </Button>
          </div>
        </div>
        <TextField
          label="Segment"
          type="number"
          min={0}
          max={31}
          value={segment}
          onChange={(e) => setSegment(e.target.value)}
          disabled={saving}
          autoComplete="off"
        />
        <TextField
          label="Erster LED"
          type="number"
          min={0}
          max={MAX_LEDS - 1}
          value={firstLed}
          onChange={(e) => setFirstLed(e.target.value)}
          disabled={saving}
          autoComplete="off"
        />
        <TextField
          label="Anzahl LEDs"
          type="number"
          min={1}
          max={MAX_LEDS}
          value={ledCount}
          onChange={(e) => setLedCount(e.target.value)}
          disabled={saving}
          autoComplete="off"
        />
      </div>
      {error && <p className="field-error">{error}</p>}
      {testing && <p className="field-hint">WLED-Verbindungstest läuft …</p>}
      {testDone && test?.ok && (
        <Callout tone="success" title="WLED erreichbar">
          {test.name ? `${test.name} ` : 'WLED '}
          {test.version ? `· v${test.version} ` : ''}
          {test.leds > 0 ? `· ${test.leds} LEDs ` : ''}
          {test.max_segments > 0 ? `· max. ${test.max_segments} Segmente` : ''}
        </Callout>
      )}
      {testDone && test && !test.ok && (
        <Callout tone="danger" title="WLED nicht erreichbar">
          <span className="inline-flex gap-sm">
            <XCircle size={14} /> {test.message || 'Verbindung fehlgeschlagen'}
          </span>
        </Callout>
      )}
      <div className="sd-printer-actions">
        <Button
          icon={<Save size={15} />}
          loading={saving}
          disabled={saving || Boolean(error)}
          onClick={() => void save()}
        >
          Lagerort-WLED speichern
        </Button>
        {hasConfig && (
          <Button
            variant="ghost"
            icon={<Trash2 size={15} />}
            disabled={saving}
            onClick={() => void clear()}
          >
            WLED entfernen
          </Button>
        )}
      </div>
    </div>
  );
}

export function LocationsPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const wled = s?.wled_config;
  const serverKey = wled ? JSON.stringify(wled.config) : '';
  const [enabled, setEnabled] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [highlightColor, setHighlightColor] = useState(DEFAULT_COLOR);
  const [spoolColor, setSpoolColor] = useState(false);
  const autoLoadRef = useRef(false);

  useEffect(() => {
    if (!wled) return;
    const c = wled.config;
    setEnabled(Boolean(c.enabled));
    setBrightness(c.brightness ?? 100);
    setHighlightColor(c.color || DEFAULT_COLOR);
    setSpoolColor(Boolean(c.spool_color));
    // Only reset drafts when the server-side configuration actually changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  useEffect(() => {
    if (!wled || wled.loaded || wled.loading || autoLoadRef.current) return;
    autoLoadRef.current = true;
    void k.act('/api/actions/wled-config-load', {}, 'WLED-Konfiguration wird von Bambuddy geladen');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wled?.loaded, wled?.loading]);

  useEffect(() => {
    void k.act('/api/actions/locations-load', {}, 'Lagerorte werden geladen');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadConfig = () => {
    void k.act('/api/actions/wled-config-load', {}, 'WLED-Konfiguration wird von Bambuddy geladen');
  };

  const loadLocations = () => {
    void k.act('/api/actions/locations-load', {}, 'Lagerorte werden geladen');
  };

  const colorValid = /^#[0-9a-fA-F]{6}$/.test(highlightColor.trim());
  const validationError = !colorValid
    ? 'Markierungsfarbe muss das Format #RRGGBB haben.'
    : !Number.isInteger(brightness) || brightness < 0 || brightness > 100
      ? 'Helligkeit muss zwischen 0 und 100 % liegen.'
      : null;

  if (!s || !wled) return <PageLoading />;

  const saving = wled.saving;
  const locations = s.storage_locations;

  const save = async () => {
    if (validationError) {
      k.toast(validationError, 'error');
      return;
    }
    await k.act(
      '/api/actions/wled-config',
      {
        enabled,
        brightness,
        color: highlightColor.trim().toUpperCase(),
        spool_color: spoolColor,
      },
      'WLED-Konfiguration wird in Bambuddy gespeichert',
    );
  };

  const header = (
    <PageHeader
      eyebrow="LAGERORTE · WLED-SPULENSUCHE"
      title={
        <>
          Lagerorte & <span className="accent">WLED</span>
        </>
      }
      lead="WLED-Spulenmarkierung für die Suche im Inventar: globale LED-Optik und pro Lagerort ein optionaler LED-Bereich (WLED-URL, Segment, erster LED und Anzahl LEDs) – gespeichert im Bambuddy-Backend."
      action={
        <Button
          variant="outline"
          icon={<RefreshCw size={15} />}
          onClick={() => {
            loadConfig();
            loadLocations();
          }}
        >
          Aktualisieren
        </Button>
      }
    />
  );

  if (!wled.loaded) {
    return (
      <>
        {header}
        <Card
          eyebrow="WLED-SPULENSUCHE"
          title="Konfiguration von Bambuddy laden"
          action={
            <Badge tone={wled.error ? 'danger' : 'muted'} dot>
              {wled.error ? 'Fehler' : wled.loading ? 'Lädt' : 'Nicht geladen'}
            </Badge>
          }
        >
          {wled.error ? (
            <Callout tone="danger" title="Konfiguration konnte nicht geladen werden">
              {wled.error}
            </Callout>
          ) : (
            <Callout tone="info" title="WLED-Konfiguration wird von Bambuddy geladen">
              Die WLED-Spulensuche wird zentral in Bambuddy gespeichert (<code>wled_spool_search_config</code>).
              Beim Öffnen dieser Seite wird die aktuelle Konfiguration vom verbundenen Bambuddy-Backend abgerufen.
            </Callout>
          )}
          <div className="sd-printer-actions">
            <Button
              variant="outline"
              icon={<RefreshCw size={15} />}
              loading={wled.loading}
              disabled={wled.loading}
              onClick={loadConfig}
            >
              Von Bambuddy laden
            </Button>
            <Button
              icon={<MapPin size={15} />}
              onClick={() => {
                window.location.hash = '#/system';
              }}
            >
              Zu System · Bambuddy-Verbindung
            </Button>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      {header}

      {wled.error && (
        <Callout tone="danger" title="Letzter Speichervorgang fehlgeschlagen">
          {wled.error}
        </Callout>
      )}

      <Card
        eyebrow="WLED-SPULENSUCHE"
        title="Aktivierung & globale LED-Optik"
        subtitle="Die Suche im Inventar (Web-UI und Touch-Konsole) meldet die gefundenen Spulen mit ihrem Lagerort an Bambuddy; Bambuddy markiert die dort konfigurierten LED-Bereiche."
        action={
          <Badge tone={enabled ? 'accent' : 'muted'} dot>
            {enabled ? 'Spulensuche aktiv' : 'Deaktiviert'}
          </Badge>
        }
      >
        <Toggle
          checked={enabled}
          onChange={setEnabled}
          label="WLED-Spulensuche aktiviert"
          hint="Wenn deaktiviert, werden keine Suchtreffer an WLED-Controller gesendet (auch nicht aus der Bambuddy-Filamentseite)."
        />
        <p className="field-hint">
          Eine leere Suche (kein Suchtext) markiert nichts – auch wenn Filter gesetzt sind. Während die Suche offen
          bleibt, wird die Markierung regelmäßig verlängert; ein geschlossener Tab oder ein Wechsel der Seite hebt sie
          auf.
        </p>
        <div className="loc-led-grid">
          <div className="field">
            <span className="field-label">Markierungsfarbe</span>
            <div className="loc-color-row">
              <input
                type="color"
                className="loc-color-picker"
                value={colorValid ? highlightColor : DEFAULT_COLOR}
                onChange={(e) => setHighlightColor(e.target.value.toUpperCase())}
                aria-label="Markierungsfarbe wählen"
              />
              <input
                className="input"
                value={highlightColor}
                onChange={(e) => setHighlightColor(e.target.value)}
                placeholder={DEFAULT_COLOR}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            <span className="field-hint">
              {spoolColor
                ? 'Wird ignoriert, solange „LED in Spulenfarbe“ aktiv ist.'
                : 'Alle Pixel einer gefundenen Spule leuchten in dieser Farbe.'}
            </span>
          </div>
          <Slider
            label="Helligkeit"
            value={brightness}
            min={0}
            max={100}
            step={1}
            onChange={setBrightness}
            format={(v) => `${v} %`}
            hint="Gilt für alle LED-Bereiche der Lagerorte."
          />
          <Toggle
            checked={spoolColor}
            onChange={setSpoolColor}
            label="LED in Spulenfarbe"
            hint="Ein Lagerort mit genau einer gefundenen Spule leuchtet in deren Filamentfarbe (sehr dunkle Farben werden aufgehellt oder fallen auf die Markierungsfarbe zurück). Bei mehreren Spulen am selben Ort gilt die Markierungsfarbe."
          />
        </div>
        <div className="sd-printer-actions">
          <Button
            icon={<Save size={16} />}
            loading={saving}
            disabled={saving || Boolean(validationError)}
            onClick={() => void save()}
          >
            WLED-Konfiguration speichern
          </Button>
          <Button
            variant="outline"
            icon={<RefreshCw size={15} />}
            disabled={saving || wled.loading}
            loading={wled.loading}
            onClick={loadConfig}
          >
            Von Bambuddy laden
          </Button>
        </div>
        {validationError && <p className="field-error">{validationError}</p>}
      </Card>

      <Card
        eyebrow="LAGERORTE"
        title="WLED-Bereiche pro Lagerort"
        subtitle="Jeder Lagerort kann optional einen WLED-Controller, ein Segment und einen LED-Bereich tragen. Mehrere Lagerorte dürfen sich Controller und Segment teilen, solange sich ihre LED-Bereiche nicht überschneiden."
        action={
          <Button variant="outline" size="sm" icon={<RefreshCw size={14} />} onClick={loadLocations} loading={s.storage_locations_loading}>
            Neu laden
          </Button>
        }
      >
        {s.location_wled_error && (
          <Callout tone="danger" title="WLED-Einstellungen konnten nicht gespeichert werden">
            {s.location_wled_error}
          </Callout>
        )}
        {locations.length === 0 ? (
          <Callout tone="info" title="Noch keine Lagerorte vorhanden">
            Lege Lagerorte in Bambuddy an (Filament → Lagerorte), damit du hier WLED-Bereiche hinterlegen kannst.
          </Callout>
        ) : (
          <div className="loc-shelf-list">
            {locations.map((loc) => (
              <LocationWledEditor key={loc.id} location={loc} />
            ))}
          </div>
        )}
      </Card>

      <Card
        eyebrow="SO FUNKTIONIERT'S"
        title="Filament-Suche → Lagerort-LEDs"
        subtitle="SpoolBuddy leitet bei aktiver Suche die Treffer an Bambuddy weiter; Bambuddy berechnet daraus die LEDs der Lagerorte."
        action={<Lightbulb size={18} />}
      >
        <p className="field-hint">
          Sobald du im Inventar suchst, sendet SpoolBuddy die sichtbaren Treffer mit <code>location_id</code> an{' '}
          <code>POST /api/v1/inventory/wled-search/highlight</code>. Bambuddy liest die WLED-Konfiguration der
          zugehörigen Lagerorte und schreibt die Pixel an die Controller. Spulen müssen dafür einem Lagerort zugewiesen
          sein; Freitext-Notizen ohne Lagerort werden nicht markiert.
        </p>
      </Card>
    </>
  );
}
