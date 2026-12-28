import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Lightbulb, Loader2, MapPin, Plus, RefreshCw, Save, Trash2, XCircle } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, Slider, TextField, Toggle } from '../components/ui';
import { useSpoolBuddy } from '../lib/store';
import type { WledShelfConfig } from '../lib/types';

const MAX_SHELVES = 4;
const MAX_LEDS_PER_SHELF = 300;
const DEFAULT_FORMAT = '{shelf} Row {row} Col {col}';

interface ShelfDraft {
  name: string;
  enabled: boolean;
  url: string;
  segmentId: string;
  rows: string;
  cols: string;
  pps: string;
}

function validLocationFormat(fmt: string): boolean {
  if (!fmt || fmt.length > 200) return false;
  let shelf = 0;
  let row = 0;
  let col = 0;
  for (let i = 0; i < fmt.length; ) {
    const c = fmt[i];
    if (c === '{') {
      const end = fmt.indexOf('}', i + 1);
      if (end < 0) return false;
      const token = fmt.slice(i + 1, end);
      if (token === 'shelf') shelf++;
      else if (token === 'row') row++;
      else if (token === 'col') col++;
      else return false;
      i = end + 1;
    } else if (c === '}') {
      return false;
    } else {
      i++;
    }
  }
  return shelf === 1 && row === 1 && col === 1;
}

function shelfToDraft(s: WledShelfConfig): ShelfDraft {
  return {
    name: s.name ?? '',
    enabled: Boolean(s.enabled),
    url: s.url ?? '',
    segmentId: String(s.segment_id ?? 0),
    rows: String(s.rows ?? 4),
    cols: String(s.cols ?? 5),
    pps: String(s.pixels_per_spool ?? 2),
  };
}

function newShelfDraft(): ShelfDraft {
  return {
    name: '',
    enabled: false,
    url: '',
    segmentId: '0',
    rows: '4',
    cols: '5',
    pps: '2',
  };
}

function shelfSummary(sh: ShelfDraft): string {
  const r = Number(sh.rows);
  const c = Number(sh.cols);
  const p = Number(sh.pps);
  if (!Number.isInteger(r) || !Number.isInteger(c) || !Number.isInteger(p) || r < 1 || c < 1 || p < 1) {
    return 'Raster unvollständig';
  }
  const leds = r * c * p;
  if (leds > MAX_LEDS_PER_SHELF) return `${r}×${c}×${p} = ${leds} LEDs (zu viele)`;
  return `${r}×${c}×${p} = ${leds} LEDs`;
}

export function LocationsPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const wled = s?.wled_config;
  const serverKey = wled ? JSON.stringify(wled.config) : '';
  const [enabled, setEnabled] = useState(false);
  const [format, setFormat] = useState(DEFAULT_FORMAT);
  const [brightness, setBrightness] = useState(100);
  const [highlightColor, setHighlightColor] = useState('#00E676');
  const [pulse, setPulse] = useState(true);
  const [spoolColor, setSpoolColor] = useState(false);
  const [shelves, setShelves] = useState<ShelfDraft[]>([]);
  const autoLoadRef = useRef(false);

  useEffect(() => {
    if (!wled) return;
    const c = wled.config;
    setEnabled(Boolean(c.enabled));
    setFormat(c.location_format || DEFAULT_FORMAT);
    setBrightness(c.brightness ?? 100);
    setHighlightColor(c.color || '#00E676');
    setPulse(c.pulse ?? true);
    setSpoolColor(Boolean(c.spool_color));
    setShelves((c.shelves ?? []).slice(0, MAX_SHELVES).map(shelfToDraft));
    // Only reset drafts when the server-side configuration actually changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  useEffect(() => {
    if (!wled || wled.loaded || wled.loading || autoLoadRef.current) return;
    autoLoadRef.current = true;
    void k.act('/api/actions/wled-config-load', {}, 'WLED-Konfiguration wird von Bambuddy geladen');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wled?.loaded, wled?.loading]);

  const loadConfig = () => {
    void k.act('/api/actions/wled-config-load', {}, 'WLED-Konfiguration wird von Bambuddy geladen');
  };

  const validationError = useMemo(() => {
    const fmt = format.trim();
    if (!fmt) return 'Location-Format darf nicht leer sein.';
    if (fmt.length > 200) return 'Location-Format darf maximal 200 Zeichen lang sein.';
    if (!validLocationFormat(fmt)) {
      return 'Location-Format muss {shelf}, {row} und {col} je einmal enthalten.';
    }
    if (!Number.isInteger(brightness) || brightness < 0 || brightness > 100) {
      return 'Helligkeit muss zwischen 0 und 100 % liegen.';
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(highlightColor.trim())) {
      return 'Markierungsfarbe muss das Format #RRGGBB haben.';
    }
    if (shelves.length > MAX_SHELVES) return 'Maximal 4 Regale werden unterstützt.';
    const seenNames = new Set<string>();
    const endpoints = new Set<string>();
    for (let i = 0; i < shelves.length; i++) {
      const sh = shelves[i];
      const label = `Regal ${i + 1}`;
      const name = sh.name.trim();
      if (!name) return `${label}: Bitte einen Regalnamen eintragen.`;
      if (name.length > 100) return `${label}: Name darf maximal 100 Zeichen lang sein.`;
      const nameKey = name.toLocaleLowerCase();
      if (seenNames.has(nameKey)) return `Regalname „${name}“ wird doppelt verwendet.`;
      seenNames.add(nameKey);
      const segment = Number(sh.segmentId);
      const rows = Number(sh.rows);
      const cols = Number(sh.cols);
      const pps = Number(sh.pps);
      if (!Number.isInteger(segment) || segment < 0 || segment > 31) {
        return `${label}: Segment muss zwischen 0 und 31 liegen.`;
      }
      if (!Number.isInteger(rows) || rows < 1 || rows > 12) {
        return `${label}: Reihen müssen zwischen 1 und 12 liegen.`;
      }
      if (!Number.isInteger(cols) || cols < 1 || cols > 12) {
        return `${label}: Spalten müssen zwischen 1 und 12 liegen.`;
      }
      if (!Number.isInteger(pps) || pps < 1 || pps > 8) {
        return `${label}: Pixel pro Spule müssen zwischen 1 und 8 liegen.`;
      }
      if (rows * cols * pps > MAX_LEDS_PER_SHELF) {
        return `${label}: maximal ${MAX_LEDS_PER_SHELF} LEDs (${rows}×${cols}×${pps} = ${rows * cols * pps}).`;
      }
      const rawUrl = sh.url.trim();
      if (rawUrl.length > 500) return `${label}: WLED-URL darf maximal 500 Zeichen lang sein.`;
      if (rawUrl) {
        let parsed: URL;
        try {
          parsed = new URL(rawUrl);
        } catch {
          return `${label}: Ungültige WLED-URL.`;
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return `${label}: WLED-URL muss http:// oder https:// verwenden.`;
        }
        if (parsed.username || parsed.password) {
          return `${label}: WLED-URL darf keine Zugangsdaten enthalten.`;
        }
      } else if (sh.enabled) {
        return `${label}: WLED-URL ist erforderlich, wenn das Regal aktiv ist.`;
      }
      if (sh.enabled && rawUrl) {
        const endpoint = `${rawUrl.replace(/\/+$/, '')}\n${segment}`;
        if (endpoints.has(endpoint)) {
          return `${label}: WLED-URL und Segment werden bereits von einem anderen Regal verwendet.`;
        }
        endpoints.add(endpoint);
      }
    }
    return null;
  }, [format, brightness, highlightColor, shelves]);

  if (!s || !wled) return <PageLoading />;

  const saving = wled.saving;
  const formatValid = validLocationFormat(format.trim());

  const updateShelf = (index: number, patch: Partial<ShelfDraft>) => {
    setShelves((prev) => prev.map((sh, i) => (i === index ? { ...sh, ...patch } : sh)));
  };

  const addShelf = () => {
    setShelves((prev) => (prev.length >= MAX_SHELVES ? prev : [...prev, newShelfDraft()]));
  };

  const removeShelf = (index: number) => {
    setShelves((prev) => prev.filter((_, i) => i !== index));
  };

  const save = async () => {
    if (validationError) {
      k.toast(validationError, 'error');
      return;
    }
    const payload = {
      enabled,
      location_format: format.trim(),
      brightness,
      color: highlightColor.trim().toUpperCase(),
      pulse,
      spool_color: spoolColor,
      shelves: shelves.map((sh) => ({
        name: sh.name.trim(),
        enabled: sh.enabled,
        url: sh.url.trim() ? sh.url.trim().replace(/\/+$/, '') : null,
        segment_id: Number(sh.segmentId),
        rows: Number(sh.rows),
        cols: Number(sh.cols),
        pixels_per_spool: Number(sh.pps),
      })),
    };
    await k.act('/api/actions/wled-config', payload, 'WLED-Konfiguration wird in Bambuddy gespeichert');
  };

  const testConnection = async (sh: ShelfDraft) => {
    const url = sh.url.trim();
    if (!url) return;
    await k.act('/api/actions/wled-test-connection', { url }, 'WLED-Verbindungstest gestartet');
  };

  const header = (
    <PageHeader
      eyebrow="LAGERORTE · WLED-SPULENSUCHE"
      title={
        <>
          Lagerorte & <span className="accent">Regale</span>
        </>
      }
      lead="WLED-Spulenmarkierung für die Suche im Inventar: Standortformat, LED-Optik und bis zu 4 Regale mit WLED-Controller konfigurieren – gespeichert im Bambuddy-Backend."
      action={
        <Button variant="outline" icon={<RefreshCw size={15} />} onClick={() => void k.refresh()}>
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
              Die WLED-Spulensuche wird zentral in Bambuddy gespeichert (<code>wled_spool_search_config</code>). Beim
              Öffnen dieser Seite wird die aktuelle Konfiguration vom verbundenen Bambuddy-Backend abgerufen.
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
              Zu System → Bambuddy-Verbindung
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
        title="Aktivierung & Standortformat"
        subtitle="Die Suche im Inventar (Web-UI und Touch-Konsole) meldet die gefundenen Spulen an Bambuddy; Bambuddy markiert sie auf den hier konfigurierten WLED-Regalen."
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
        <div className="sd-form-grid">
          <TextField
            label="Location-Format"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            placeholder={DEFAULT_FORMAT}
            autoComplete="off"
            spellCheck={false}
            error={
              format.trim() && !formatValid
                ? 'Muss {shelf}, {row} und {col} je einmal enthalten (maximal 200 Zeichen).'
                : undefined
            }
          />
        </div>
        <p className="field-hint">
          Platzhalter <code>{'{shelf}'}</code>, <code>{'{row}'}</code> und <code>{'{col}'}</code> je genau einmal
          (1-basiert). Reihenfolge, Trennzeichen und Texte sind frei wählbar, z. B.{' '}
          <code>{'{shelf}/{row}/{col}'}</code> oder <code>{'{row}-{col}@{shelf}'}</code>. So wird der Lagerort einer
          Spule (z. B. <code>Billy-01 Row 2 Col 5</code>) in Regal, Reihe und Spalte zerlegt.
        </p>
      </Card>

      <Card
        eyebrow="LED-OPTIK"
        title="WLED-Darstellung"
        subtitle="Gemeinsame Optik für alle konfigurierten WLED-Regale: Helligkeit, Markierungsfarbe, Puls und LED in Spulenfarbe."
        action={
          <Badge tone="accent" dot>
            Fernbedienung
          </Badge>
        }
      >
        <div className="loc-led-grid">
          <div className="field">
            <span className="field-label">Markierungsfarbe</span>
            <div className="loc-color-row">
              <input
                type="color"
                className="loc-color-picker"
                value={/^#[0-9a-fA-F]{6}$/.test(highlightColor) ? highlightColor : '#00E676'}
                onChange={(e) => setHighlightColor(e.target.value.toUpperCase())}
                aria-label="Markierungsfarbe wählen"
              />
              <input
                className="input"
                value={highlightColor}
                onChange={(e) => setHighlightColor(e.target.value)}
                placeholder="#00E676"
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
            hint="Gilt für alle LED-Streifen aller konfigurierten WLED-Regale."
          />
          <Toggle
            checked={pulse}
            onChange={setPulse}
            label="Fundstellen pulsieren"
            hint="Gefundene Spulen atmen sanft (28–100 % über 1,6 s), damit sie im Schrank sofort auffallen."
          />
          <Toggle
            checked={spoolColor}
            onChange={setSpoolColor}
            label="LED in Spulenfarbe"
            hint="Jede gefundene Spule leuchtet in ihrer eigenen Filamentfarbe statt in der Markierungsfarbe."
          />
        </div>
      </Card>

      <Card
        eyebrow="REGALE"
        title="WLED-Regale & Raster"
        subtitle="Bis zu 4 Regale, jedes mit eigener WLED-URL (Controller oder Segment), Segment-ID und Raster."
        action={
          <Button
            variant="outline"
            icon={<Plus size={15} />}
            disabled={shelves.length >= MAX_SHELVES || saving}
            onClick={addShelf}
          >
            Regal hinzufügen
          </Button>
        }
      >
        {shelves.length === 0 ? (
          <Callout tone="info" title="Noch keine Regale konfiguriert">
            Ohne Regal werden keine Suchtreffer markiert. Füge ein Regal hinzu und hinterlege WLED-URL, Segment-ID,
            Reihen, Spalten und Pixel pro Spule.
          </Callout>
        ) : (
          <div className="loc-shelf-list">
            {shelves.map((sh, si) => {
              const testUrl = sh.url.trim();
              const test = s.wled_test;
              const matchesTest = Boolean(testUrl) && test.url === testUrl;
              const testing = matchesTest && test.running;
              const testDone = matchesTest && test.done && !test.running;
              return (
                <div key={si} className={`loc-shelf ${sh.enabled ? 'is-enabled' : ''}`}>
                  <div className="loc-shelf-head">
                    <label className="loc-shelf-check">
                      <input
                        type="checkbox"
                        checked={sh.enabled}
                        onChange={(e) => updateShelf(si, { enabled: e.target.checked })}
                        aria-label={`Regal ${si + 1} aktivieren`}
                      />
                      <span>
                        Regal {si + 1}
                        {sh.name.trim() ? ` · ${sh.name.trim()}` : ''}
                      </span>
                    </label>
                    <div className="loc-shelf-meta">
                      <span className="loc-shelf-summary">{shelfSummary(sh)}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 size={15} />}
                        aria-label={`Regal ${si + 1} entfernen`}
                        title="Regal entfernen"
                        disabled={saving}
                        onClick={() => removeShelf(si)}
                      />
                    </div>
                  </div>
                  <div className="loc-shelf-fields">
                    <TextField
                      label="Regalname"
                      value={sh.name}
                      onChange={(e) => updateShelf(si, { name: e.target.value })}
                      placeholder={`Billy-${String(si + 1).padStart(2, '0')}`}
                      maxLength={100}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <TextField
                      label="Segment-ID"
                      type="number"
                      min={0}
                      max={31}
                      value={sh.segmentId}
                      onChange={(e) => updateShelf(si, { segmentId: e.target.value })}
                      autoComplete="off"
                    />
                    <TextField
                      label="Reihen"
                      type="number"
                      min={1}
                      max={12}
                      value={sh.rows}
                      onChange={(e) => updateShelf(si, { rows: e.target.value })}
                      autoComplete="off"
                    />
                    <TextField
                      label="Spalten"
                      type="number"
                      min={1}
                      max={12}
                      value={sh.cols}
                      onChange={(e) => updateShelf(si, { cols: e.target.value })}
                      autoComplete="off"
                    />
                    <TextField
                      label="Pixel/Spule"
                      type="number"
                      min={1}
                      max={8}
                      value={sh.pps}
                      onChange={(e) => updateShelf(si, { pps: e.target.value })}
                      autoComplete="off"
                    />
                    <div className="field loc-shelf-url">
                      <label className="field-label" htmlFor={`wled-url-${si}`}>
                        WLED-URL
                      </label>
                      <div className="loc-url-row">
                        <input
                          id={`wled-url-${si}`}
                          className="input"
                          type="url"
                          value={sh.url}
                          onChange={(e) => updateShelf(si, { url: e.target.value })}
                          placeholder="http://192.168.1.50"
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          icon={testing ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
                          loading={testing}
                          disabled={!testUrl || testing}
                          onClick={() => void testConnection(sh)}
                        >
                          Testen
                        </Button>
                      </div>
                    </div>
                  </div>
                  {testing && <p className="field-hint">WLED-Verbindungstest läuft …</p>}
                  {testDone && test.ok && (
                    <Callout tone="success" title="WLED erreichbar">
                      {test.name ? `${test.name} ` : 'WLED '}
                      {test.version ? `· v${test.version} ` : ''}
                      {test.leds > 0 ? `· ${test.leds} LEDs ` : ''}
                      {test.max_segments > 0 ? `· max. ${test.max_segments} Segmente` : ''}
                    </Callout>
                  )}
                  {testDone && !test.ok && (
                    <Callout tone="danger" title="WLED nicht erreichbar">
                      <span className="inline-flex gap-sm">
                        <XCircle size={14} /> {test.message || 'Verbindung fehlgeschlagen'}
                      </span>
                    </Callout>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card
        eyebrow="SPEICHERN"
        title="In Bambuddy speichern"
        subtitle="Speichert Standortformat, LED-Optik und Regale in Bambuddys Einstellung wled_spool_search_config. Die Änderung gilt sofort für Inventar-Suche und Filament-Suche in Bambuddy."
      >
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
        {validationError ? (
          <p className="field-error">{validationError}</p>
        ) : (
          <p className="field-hint">
            Verbindungstest: <code>POST /api/v1/inventory/wled-search/test-connection</code>. Speichern:{' '}
            <code>PUT /api/v1/inventory/wled-search/config</code>. Die gleiche Konfiguration findest du in Bambuddy
            unter <strong>Einstellungen → WLED → Spulensuche-Hervorhebung</strong>.
          </p>
        )}
      </Card>

      <Card
        eyebrow="SO FUNKTIONIERT'S"
        title="Filament-Suche → Regal-LEDs"
        subtitle="SpoolBuddy leitet bei aktiver Suche die Treffer an Bambuddy weiter; Bambuddy berechnet daraus die LEDs."
        action={<Lightbulb size={18} />}
      >
        <p className="field-hint">
          Sobald du im Inventar suchst, sendet SpoolBuddy die sichtbaren Treffer an{' '}
          <code>POST /api/v1/inventory/wled-search/highlight</code>. Bambuddy zerlegt den Lagerort jeder Spule mit dem
          Location-Format, rechnet ihn auf das Regal-Raster um und schreibt die Pixel an die WLED-Controller. Leerst du
          die Suche oder verlässt die Inventarseite, wird die Markierung aufgehoben; WLED-Segmente werden dabei
          entsperrt.
        </p>
      </Card>
    </>
  );
}
