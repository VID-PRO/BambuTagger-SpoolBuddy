import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, RefreshCw, Save } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, Slider, TextField, Toggle } from '../components/ui';
import { useSpoolBuddy } from '../lib/store';
import type { LocationShelfConfig, LocationTargetConfig } from '../lib/types';

const MAX_LEDS_PER_SHELF = 300;
const FALLBACK_PINS = [10, 11, 12, 13, 14, 17, 18];
const DEFAULT_FORMAT = '{shelf} Row {row} Col {col}';

interface ShelfDraft {
  name: string;
  pin: string;
  rows: string;
  cols: string;
  pps: string;
  enabled: boolean;
}

interface TargetDraft {
  url: string;
  loaded: boolean;
  allowedPins: number[];
  shelves: ShelfDraft[];
}

const buddyHost = (url: string) => url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');

function validLocationFormat(fmt: string): boolean {
  if (!fmt || fmt.length >= 64) return false;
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

function shelfToDraft(s: LocationShelfConfig): ShelfDraft {
  return {
    name: s.name ?? '',
    pin: String(s.pin ?? ''),
    rows: String(s.rows ?? 4),
    cols: String(s.cols ?? 5),
    pps: String(s.pixelsPerSpool ?? 2),
    enabled: Boolean(s.enabled),
  };
}

function targetToDraft(t: LocationTargetConfig): TargetDraft {
  const shelves = (t.shelves ?? []).slice(0, 4).map(shelfToDraft);
  while (shelves.length < 4) {
    shelves.push({
      name: '',
      pin: String(10 + shelves.length),
      rows: '4',
      cols: '5',
      pps: '2',
      enabled: false,
    });
  }
  return {
    url: t.url,
    loaded: t.loaded,
    allowedPins: [...(t.allowedPins ?? [])],
    shelves,
  };
}

function draftSummary(sh: ShelfDraft): string {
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

function allowedPinsFor(t: TargetDraft): number[] {
  return t.allowedPins.length ? t.allowedPins : FALLBACK_PINS;
}

function pinOptions(allowed: number[], current: string): number[] {
  const cur = Number(current);
  const list = [...allowed];
  if (Number.isInteger(cur) && cur >= 0 && !list.includes(cur)) list.push(cur);
  return list;
}

export function LocationsPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const cfg = s?.locations_config;
  const sync = s?.locations_sync;
  const serverKey = JSON.stringify(cfg ?? null);
  const [format, setFormat] = useState(DEFAULT_FORMAT);
  const [brightness, setBrightness] = useState(75);
  const [highlightColor, setHighlightColor] = useState('#00E676');
  const [pulse, setPulse] = useState(true);
  const [spoolColor, setSpoolColor] = useState(false);
  const [targets, setTargets] = useState<TargetDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [pullRequested, setPullRequested] = useState(false);
  const autoPullRef = useRef(false);

  useEffect(() => {
    if (!cfg) return;
    setFormat(cfg.locationFormat || DEFAULT_FORMAT);
    setBrightness(cfg.led?.brightness ?? 75);
    setHighlightColor(cfg.led?.highlightColor || '#00E676');
    setPulse(cfg.led?.pulse ?? true);
    setSpoolColor(cfg.led?.spoolColor ?? false);
    setTargets((cfg.targets ?? []).map(targetToDraft));
    // Only reset drafts when the server-side configuration actually changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  const syncRunning = Boolean(sync?.running);
  const hasUnloaded = (cfg?.targets ?? []).some((t) => !t.loaded);

  useEffect(() => {
    if (!s || !cfg || syncRunning || !hasUnloaded || autoPullRef.current) return;
    autoPullRef.current = true;
    void k.act(
      '/api/actions/locations-pull',
      { includeShared: !cfg.saved },
      'Konfiguration wird von den BuddySearch-Geräten geladen',
    );
  }, [s, cfg, syncRunning, hasUnloaded, k]);

  const resultsByUrl = useMemo(() => {
    const map = new Map<string, { ok: boolean; message: string }>();
    for (const r of sync?.results ?? []) map.set(r.url, { ok: r.ok, message: r.message });
    return map;
  }, [sync?.results]);

  if (!s) return <PageLoading />;

  const formatValid = validLocationFormat(format.trim());
  const pullRunning = pullRequested || (syncRunning && sync?.mode === 'pull');

  const updateShelf = (targetIndex: number, shelfIndex: number, patch: Partial<ShelfDraft>) => {
    setTargets((prev) =>
      prev.map((t, ti) =>
        ti !== targetIndex
          ? t
          : { ...t, shelves: t.shelves.map((sh, si) => (si === shelfIndex ? { ...sh, ...patch } : sh)) },
      ),
    );
  };

  const validateAll = (): string | null => {
    if (!formatValid) {
      return 'Location-Format muss {shelf}, {row} und {col} je einmal enthalten (maximal 63 Zeichen).';
    }
    if (!Number.isInteger(brightness) || brightness < 0 || brightness > 100) {
      return 'Helligkeit muss zwischen 0 und 100 % liegen.';
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(highlightColor.trim())) {
      return 'Markierungsfarbe muss das Format #RRGGBB haben.';
    }
    if (targets.length === 0) return 'Keine BuddySearch-Geräte konfiguriert.';
    const seenNames = new Set<string>();
    for (const t of targets) {
      const label = buddyHost(t.url);
      const allowed = allowedPinsFor(t);
      if (t.shelves.length !== 4) return `${label}: Es müssen genau 4 Regale konfiguriert sein.`;
      let enabledCount = 0;
      const pins = new Set<number>();
      for (let i = 0; i < t.shelves.length; i++) {
        const sh = t.shelves[i];
        const name = sh.name.trim();
        const pin = Number(sh.pin);
        const rows = Number(sh.rows);
        const cols = Number(sh.cols);
        const pps = Number(sh.pps);
        const where = `${label} · Regal ${i + 1}`;
        if (name.length > 31) return `${where}: Name darf maximal 31 Zeichen lang sein.`;
        if (!Number.isInteger(pin) || !allowed.includes(pin)) {
          return `${where}: GPIO muss einer der erlaubten Pins ${allowed.join(', ')} sein.`;
        }
        if (!Number.isInteger(rows) || rows < 1 || rows > 12) {
          return `${where}: Reihen müssen zwischen 1 und 12 liegen.`;
        }
        if (!Number.isInteger(cols) || cols < 1 || cols > 12) {
          return `${where}: Spalten müssen zwischen 1 und 12 liegen.`;
        }
        if (!Number.isInteger(pps) || pps < 1 || pps > 8) {
          return `${where}: Pixel pro Spule müssen zwischen 1 und 8 liegen.`;
        }
        const leds = rows * cols * pps;
        if (leds > MAX_LEDS_PER_SHELF) {
          return `${where}: maximal ${MAX_LEDS_PER_SHELF} LEDs (${rows}×${cols}×${pps} = ${leds}).`;
        }
        if (!sh.enabled) continue;
        if (!name) return `${where}: Bitte einen Regalnamen eintragen.`;
        const key = name.toLowerCase();
        if (seenNames.has(key)) return `Regalname „${name}“ wird doppelt verwendet.`;
        if (pins.has(pin)) return `${label}: GPIO ${pin} wird von mehreren aktiven Regalen verwendet.`;
        seenNames.add(key);
        pins.add(pin);
        enabledCount++;
      }
      if (enabledCount === 0) return `${label}: Mindestens ein Regal muss aktiviert sein.`;
    }
    return null;
  };

  const save = async () => {
    const err = validateAll();
    if (err) {
      k.toast(err, 'error');
      return;
    }
    setSaving(true);
    const payload = {
      locationFormat: format.trim(),
      led: {
        brightness,
        highlightColor: highlightColor.trim().toUpperCase(),
        pulse,
        spoolColor,
      },
      targets: targets.map((t) => ({
        url: t.url,
        shelves: t.shelves.map((sh) => ({
          name: sh.name.trim(),
          pin: Number(sh.pin),
          enabled: sh.enabled,
          rows: Number(sh.rows),
          cols: Number(sh.cols),
          pixelsPerSpool: Number(sh.pps),
        })),
      })),
    };
    await k.act(
      '/api/actions/locations-config',
      payload,
      'Konfiguration gespeichert – Verteilung an BuddySearch gestartet',
    );
    setSaving(false);
  };

  const pull = async () => {
    setPullRequested(true);
    await k.act('/api/actions/locations-pull', { includeShared: true }, 'BuddySearch-Konfiguration wird geladen');
    setPullRequested(false);
  };

  return (
    <>
      <PageHeader
        eyebrow="LAGERORTE · BUDDYSEARCH"
        title={
          <>
            Lagerorte & <span className="accent">Regale</span>
          </>
        }
        lead="Location-Format, LED-Optik und Regal-Konfiguration zentral für alle BuddySearch-Geräte festlegen, speichern und verteilen."
        action={
          <Button variant="outline" icon={<RefreshCw size={15} />} onClick={() => void k.refresh()}>
            Aktualisieren
          </Button>
        }
      />

      {targets.length === 0 ? (
        <Card eyebrow="BUDDYSEARCH" title="Keine Geräte konfiguriert">
          <Callout tone="info" title="Zuerst BuddySearch-Geräte hinzufügen">
            Hinterlege unter <strong>System → BuddySearch</strong> die Hostnamen deiner BuddySearch-Geräte (bis zu 8).
            Danach kannst du hier Location-Format, LED-Optik und Regale zentral pflegen und an alle Geräte verteilen.
          </Callout>
          <div className="hero-actions">
            <Button
              icon={<MapPin size={15} />}
              onClick={() => {
                window.location.hash = '#/system';
              }}
            >
              Zu System → BuddySearch
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {syncRunning && (
            <Callout
              tone="info"
              title={
                sync?.mode === 'pull'
                  ? 'Konfiguration wird von den BuddySearch-Geräten geladen'
                  : 'Konfiguration wird an die BuddySearch-Geräte verteilt'
              }
            >
              Fortschritt: {sync?.done ?? 0} / {sync?.total ?? 0} Geräte. Die Seite aktualisiert sich automatisch.
            </Callout>
          )}

          <Card
            eyebrow="LOCATION-FORMAT"
            title="Spulenposition im Regal"
            subtitle="Ein gemeinsames Format für alle BuddySearch-Geräte: legt fest, wie Bambuddy-Lagerorte in Regal, Reihe und Spalte zerlegt werden."
            action={
              <Badge tone={formatValid ? 'accent' : 'warning'} dot>
                {formatValid ? 'Format gültig' : 'Format prüfen'}
              </Badge>
            }
          >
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
                    ? 'Muss {shelf}, {row} und {col} je einmal enthalten (maximal 63 Zeichen).'
                    : undefined
                }
              />
            </div>
            <p className="field-hint">
              Platzhalter <code>{'{shelf}'}</code>, <code>{'{row}'}</code> und <code>{'{col}'}</code> je genau einmal
              (1-basiert). Reihenfolge, Trennzeichen und Texte sind frei wählbar, z. B.{' '}
              <code>{'{shelf}/{row}/{col}'}</code> oder <code>{'{row}-{col}@{shelf}'}</code>. Das Format wird beim
              Speichern an alle Geräte gesendet.
            </p>
          </Card>

          <Card
            eyebrow="LED-BAND"
            title="LED-Einstellungen"
            subtitle="Gemeinsame LED-Optik für alle BuddySearch-Geräte: Helligkeit, Markierungsfarbe, Puls und LED in Spulenfarbe."
            action={
              <Badge tone="accent" dot>
                Zentral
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
                hint="Gilt für alle LED-Streifen aller BuddySearch-Geräte."
              />
              <Toggle
                checked={pulse}
                onChange={setPulse}
                label="Fundstellen pulsieren"
                hint="Gefundene Spulen atmen sanft, damit sie im Schrank sofort auffallen."
              />
              <Toggle
                checked={spoolColor}
                onChange={setSpoolColor}
                label="LED in Spulenfarbe"
                hint="Jede gefundene Spule leuchtet in ihrer eigenen Filamentfarbe statt in der Markierungsfarbe."
              />
            </div>
          </Card>

          {targets.map((t, ti) => {
            const allowed = allowedPinsFor(t);
            const enabledCount = t.shelves.filter((sh) => sh.enabled).length;
            const ledCount = t.shelves.reduce((sum, sh) => {
              if (!sh.enabled) return sum;
              const r = Number(sh.rows);
              const c = Number(sh.cols);
              const p = Number(sh.pps);
              if (!Number.isInteger(r) || !Number.isInteger(c) || !Number.isInteger(p) || r < 1 || c < 1 || p < 1) {
                return sum;
              }
              return sum + r * c * p;
            }, 0);
            const res = resultsByUrl.get(t.url);
            return (
              <Card
                key={t.url}
                eyebrow={`BUDDYSEARCH-GERÄT ${ti + 1}`}
                title={buddyHost(t.url)}
                subtitle={`${enabledCount} aktive${enabledCount === 1 ? 's' : ''} Regal${enabledCount === 1 ? '' : 'e'} · ${ledCount} LEDs`}
                action={
                  res ? (
                    <Badge tone={res.ok ? 'accent' : 'danger'} dot>
                      {res.ok ? 'Synchronisiert' : 'Fehler'}
                    </Badge>
                  ) : !t.loaded ? (
                    <Badge tone="warning" dot>
                      Nicht geladen
                    </Badge>
                  ) : (
                    <Badge tone="muted" dot>
                      Bereit
                    </Badge>
                  )
                }
              >
                {res && !res.ok && (
                  <Callout tone="danger" title="Letzter Vorgang fehlgeschlagen">
                    {res.message || 'Unbekannter Fehler'}
                  </Callout>
                )}
                {!t.loaded && (
                  <Callout tone="info" title="Noch keine Konfiguration von diesem Gerät geladen">
                    Die Regale unten sind Platzhalter. Mit „Von Geräten laden“ (oder automatisch beim Öffnen) werden die
                    aktuellen Werte des Geräts übernommen.
                  </Callout>
                )}
                <p className="field-hint loc-pin-hint">
                  Erlaubte LED-GPIOs: <strong>{allowed.join(', ')}</strong>
                  {t.allowedPins.length
                    ? ' (vom Gerät gelesen)'
                    : ' (Standardannahme – wird beim Laden vom Gerät aktualisiert)'}
                </p>
                <div className="loc-shelf-list">
                  {t.shelves.map((sh, si) => (
                    <div key={si} className={`loc-shelf ${sh.enabled ? 'is-enabled' : ''}`}>
                      <div className="loc-shelf-head">
                        <label className="loc-shelf-check">
                          <input
                            type="checkbox"
                            checked={sh.enabled}
                            onChange={(e) => updateShelf(ti, si, { enabled: e.target.checked })}
                            aria-label={`Regal ${si + 1} von ${buddyHost(t.url)} aktivieren`}
                          />
                          <span>Regal {si + 1}</span>
                        </label>
                        <span className="loc-shelf-summary">{draftSummary(sh)}</span>
                      </div>
                      <div className="loc-shelf-fields">
                        <TextField
                          label="Regalname"
                          value={sh.name}
                          onChange={(e) => updateShelf(ti, si, { name: e.target.value })}
                          placeholder={`Billy-${String(ti * 4 + si + 1).padStart(2, '0')}`}
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <div className="field">
                          <label className="field-label" htmlFor={`loc-pin-${ti}-${si}`}>
                            Daten-GPIO
                          </label>
                          <select
                            id={`loc-pin-${ti}-${si}`}
                            className="input"
                            value={sh.pin}
                            onChange={(e) => updateShelf(ti, si, { pin: e.target.value })}
                          >
                            {pinOptions(allowed, sh.pin).map((p) => (
                              <option key={p} value={String(p)}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <TextField
                          label="Reihen"
                          type="number"
                          min={1}
                          max={12}
                          value={sh.rows}
                          onChange={(e) => updateShelf(ti, si, { rows: e.target.value })}
                          autoComplete="off"
                        />
                        <TextField
                          label="Spalten"
                          type="number"
                          min={1}
                          max={12}
                          value={sh.cols}
                          onChange={(e) => updateShelf(ti, si, { cols: e.target.value })}
                          autoComplete="off"
                        />
                        <TextField
                          label="Pixel/Spule"
                          type="number"
                          min={1}
                          max={8}
                          value={sh.pps}
                          onChange={(e) => updateShelf(ti, si, { pps: e.target.value })}
                          autoComplete="off"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}

          <Card
            eyebrow="VERTEILEN"
            title="Zentral speichern & verteilen"
            subtitle="Speichert die Konfiguration im SpoolBuddy und sendet Location-Format, LED-Einstellungen sowie Regale an alle BuddySearch-Geräte."
          >
            <div className="sd-printer-actions">
              <Button
                icon={<Save size={16} />}
                loading={saving}
                disabled={saving || pullRequested || syncRunning || !formatValid}
                onClick={() => void save()}
              >
                Speichern & an alle Geräte verteilen
              </Button>
              <Button
                variant="outline"
                icon={<RefreshCw size={15} />}
                loading={pullRunning}
                disabled={saving || pullRunning || syncRunning}
                onClick={() => void pull()}
              >
                Von Geräten laden
              </Button>
            </div>
            <p className="field-hint">
              Beim Verteilen wird pro Gerät <code>PUT /api/config/bambuddy</code> mit dem Location-Format und{' '}
              <code>PUT /api/config/led</code> mit Helligkeit, Markierungsfarbe, Puls, LED in Spulenfarbe und den 4
              Regalen gesendet. Regalnamen müssen über alle Geräte eindeutig sein; pro Gerät gilt die 4-Regale-Grenze.
            </p>
          </Card>
        </>
      )}
    </>
  );
}
