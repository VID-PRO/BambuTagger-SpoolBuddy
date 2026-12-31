import { useEffect, useState } from 'react';
import { CloudDownload, Cpu, Database, FileUp, HardDrive, RefreshCw, RotateCcw, Save, Server, Tag } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, Modal, ProgressBar, TextField } from '../components/ui';
import { formatBytes, formatUptime } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';
import { TIMEZONE_OPTIONS } from '../lib/timezones';

const LABEL_TEMPLATE_OPTIONS = [
  { value: 'roll', label: 'Roll (Labelprinter-Band)' },
  { value: 'ams_holder_74x33', label: 'AMS-Halter klein (74 × 33 mm)' },
  { value: 'ams_holder_75x55', label: 'AMS-Halter groß (75 × 55 mm)' },
  { value: 'box_40x30', label: 'Box-Etikett (40 × 30 mm)' },
  { value: 'box_62x29', label: 'Box-Etikett (62 × 29 mm)' },
  { value: 'dymo_11352', label: 'DYMO 11352 Adressetikett (54 × 25 mm)' },
  { value: 'dymo_99012', label: 'DYMO 99012/99013 Adressetikett (89 × 36 mm)' },
];

const ROLL_LENGTH_MIN = 20;
const ROLL_LENGTH_MAX = 200;

const LABEL_FIELD_OPTIONS = [
  { id: 'brand', label: 'Marke' },
  { id: 'material', label: 'Material & Subtyp' },
  { id: 'hex', label: 'Farbcode' },
  { id: 'name', label: 'Farb-/Filamentname' },
  { id: 'location', label: 'Lagerort' },
  { id: 'material_number', label: 'Materialnummer' },
  { id: 'temps', label: 'Düsentemperatur' },
  { id: 'weight', label: 'Nettogewicht' },
  { id: 'note', label: 'Notiz' },
  { id: 'added', label: 'Hinzugefügt' },
  { id: 'qr', label: 'QR-Code' },
  { id: 'spool_id', label: 'Spulen-ID' },
];

export function SystemPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const [rebootOpen, setRebootOpen] = useState(false);
  const [gh, setGh] = useState<{ current?: string; latest?: string; update?: boolean; size?: number } | null>(null);
  const [ghPhase, setGhPhase] = useState<'idle' | 'checking' | 'installing' | 'done' | 'error'>('idle');
  const [ghError, setGhError] = useState<string | null>(null);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upPhase, setUpPhase] = useState<'idle' | 'uploading' | 'done' | 'error'>('idle');
  const [upPct, setUpPct] = useState(0);
  const [upError, setUpError] = useState<string | null>(null);
  const [backendUrl, setBackendUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [backendSaving, setBackendSaving] = useState(false);
  const [timezone, setTimezone] = useState('Europe/Berlin');
  const [tzSaving, setTzSaving] = useState(false);
  const [lpHost, setLpHost] = useState('0.0.0.0');
  const [lpMedia, setLpMedia] = useState(38);
  const [lpTemplate, setLpTemplate] = useState('roll');
  const [lpRollLength, setLpRollLength] = useState('30');
  const [lpFields, setLpFields] = useState<string[]>([]);
  const [lpSaving, setLpSaving] = useState(false);

  useEffect(() => {
    if (s?.backend_url) setBackendUrl(s.backend_url);
  }, [s?.backend_url]);

  useEffect(() => {
    if (s?.timezone) setTimezone(s.timezone);
  }, [s?.timezone]);

  useEffect(() => {
    const lp = s?.label_printer;
    if (!lp?.present) return;
    setLpHost(lp.host || '0.0.0.0');
    setLpMedia(lp.media || 38);
    setLpTemplate(lp.template || 'roll');
    setLpRollLength(String(lp.roll_length_mm || 30));
    setLpFields((lp.fields || '').split(',').map((f) => f.trim()).filter(Boolean));
  }, [s?.label_printer?.host, s?.label_printer?.media, s?.label_printer?.template, s?.label_printer?.roll_length_mm, s?.label_printer?.fields, s?.label_printer?.present]);

  if (!s) return <PageLoading />;
  const m = s.meta;
  const heapUsed = Math.max(0, m.heap_total - m.heap_free);
  const psramUsed = Math.max(0, m.psram_total - m.psram_free);
  const tw = s.tag_write;
  const twActive = tw.stage !== 'none';

  const apiBase = k.backend?.baseUrl ?? '';
  const rawVer = m.project_version || m.firmware || '';
  const currentVer = rawVer ? (/^v/i.test(rawVer) ? rawVer : `v${rawVer}`) : '';
  const ghBusy = ghPhase === 'installing';
  const upBusy = upPhase === 'uploading';

  const saveBackend = async () => {
    const url = backendUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      k.toast('Die Bambuddy-URL muss mit http:// oder https:// beginnen.', 'error');
      return;
    }
    setBackendSaving(true);
    const payload: Record<string, string> = { backend_url: url };
    if (apiKey.trim()) payload.api_key = apiKey.trim();
    const ok = await k.act('/api/actions/backend-config', payload, 'Bambuddy-Verbindung gespeichert \u2013 Verbindung wird hergestellt');
    if (ok) setApiKey('');
    setBackendSaving(false);
  };

  const saveTimezone = async () => {
    setTzSaving(true);
    const ok = await k.act('/api/actions/timezone', { timezone }, 'Zeitzone gespeichert');
    setTzSaving(false);
    if (ok) setTimezone(timezone);
  };

  const saveLabelPrinter = async () => {
    const lp = s?.label_printer;
    if (!lp?.present) return;
    const payload: Record<string, string | number> = { template: lpTemplate };
    if (lp.host_configurable) {
      const host = lpHost.trim();
      if (!host || host.length > 127 || !/^[a-zA-Z0-9._-]+$/.test(host)) {
        k.toast('Bitte eine gültige IP-Adresse oder einen Hostname angeben.', 'error');
        return;
      }
      payload.host = host;
    }
    if (lp.media_configurable) {
      payload.media = lpMedia;
    }
    if (lpTemplate === 'roll') {
      const length = Number(lpRollLength);
      if (!Number.isInteger(length) || length < ROLL_LENGTH_MIN || length > ROLL_LENGTH_MAX) {
        k.toast(`Etikettenlänge muss zwischen ${ROLL_LENGTH_MIN} und ${ROLL_LENGTH_MAX} mm liegen.`, 'error');
        return;
      }
      payload.roll_length = length;
    }
    payload.fields = LABEL_FIELD_OPTIONS.map((f) => f.id)
      .filter((id) => lpFields.includes(id))
      .join(',');
    setLpSaving(true);
    const ok = await k.act('/api/actions/label-printer-config', payload, 'Labelprinter-Einstellungen gespeichert');
    setLpSaving(false);
    if (ok) {
      setLpHost(String(payload.host ?? lpHost).trim());
    }
  };

  const checkGh = async () => {
    setGhError(null);
    setGhPhase('checking');
    try {
      if (k.mode === 'demo') {
        await new Promise((r) => setTimeout(r, 400));
        setGh({ current: currentVer, latest: currentVer, update: false, size: 0 });
        setGhPhase('idle');
        return;
      }
      const r = await fetch(`${apiBase}/api/ota/check`, { cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || j.ok === false) throw new Error((j && j.error) || `HTTP ${r.status}`);
      setGh(j);
      setGhPhase('idle');
    } catch (e) {
      setGhError(e instanceof Error ? e.message : String(e));
      setGhPhase('error');
    }
  };

  const installGh = async () => {
    if (!gh || !gh.update || ghBusy) return;
    if (!confirm(`Firmware ${gh.latest} von GitHub installieren? Das Gerät startet danach neu.`)) return;
    setGhError(null);
    setGhPhase('installing');
    try {
      if (k.mode === 'demo') {
        await new Promise((r) => setTimeout(r, 1200));
        setGhPhase('done');
        k.toast('Demo: Update abgeschlossen', 'ok');
        return;
      }
      const r = await fetch(`${apiBase}/api/ota/github`, { method: 'POST' });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || j.ok === false) throw new Error((j && j.error) || `HTTP ${r.status}`);
      setGhPhase('done');
      k.toast('Firmware-Update von GitHub erfolgreich abgeschlossen', 'ok');
    } catch (e) {
      setGhError(e instanceof Error ? e.message : String(e));
      setGhPhase('error');
    }
  };

  const uploadLocal = () => {
    if (!upFile || upBusy) return;
    if (!/\.bin$/i.test(upFile.name)) {
      setUpError('Bitte eine Firmware-Datei mit der Endung .bin auswählen.');
      setUpPhase('error');
      return;
    }
    setUpError(null);
    setUpPct(0);
    setUpPhase('uploading');
    if (k.mode === 'demo') {
      let p = 0;
      const t = window.setInterval(() => {
        p += 10;
        setUpPct(Math.min(100, p));
        if (p >= 100) {
          window.clearInterval(t);
          setUpPhase('done');
        }
      }, 90);
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${apiBase}/api/ota/upload`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.timeout = 180000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setUpPct(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let j: { ok?: boolean; error?: string } | null = null;
      try {
        j = JSON.parse(xhr.responseText || 'null');
      } catch {
        /* ignore */
      }
      if (xhr.status === 200 && j && j.ok) {
        setUpPct(100);
        setUpPhase('done');
        k.toast('Firmware-Update erfolgreich – Gerät startet neu', 'ok');
      } else {
        setUpError((j && j.error) || `HTTP ${xhr.status}`);
        setUpPhase('error');
      }
    };
    xhr.onerror = () => {
      setUpError('Netzwerkfehler beim Firmware-Upload.');
      setUpPhase('error');
    };
    xhr.ontimeout = () => {
      setUpError('Zeitüberschreitung beim Firmware-Upload.');
      setUpPhase('error');
    };
    xhr.send(upFile);
  };

  return (
    <>
      <PageHeader
        eyebrow="SYSTEM · GERÄT & FIRMWARE"
        title={
          <>
            Aktuell. <span className="accent">Transparent. Immer erreichbar.</span>
          </>
        }
        lead="Geräteinformationen, Speicherwerte und Neustart des SpoolBuddy. Firmware-Updates werden über ESPHome bzw. Home Assistant eingespielt."
        action={
          <Button variant="outline" icon={<RefreshCw size={15} />} onClick={() => void k.refresh()}>
            Aktualisieren
          </Button>
        }
      />

      <Card
        eyebrow="BAMBUDDY-VERBINDUNG"
        title="Bambuddy-Backend"
        subtitle="Adresse und API-Key des Bambuddy-Servers. Der SpoolBuddy verbindet sich ausschließlich mit Bambuddy; Drucker, AMS und Aufträge werden dort verwaltet."
        action={<Badge tone={s.backend_state === 'registered' ? 'accent' : 'warning'} dot>{s.backend_state === 'registered' ? 'Verbunden' : s.backend_state}</Badge>}
      >
        <div className="sd-form-grid">
          <TextField
            label="Bambuddy-URL"
            value={backendUrl}
            onChange={(e) => setBackendUrl(e.target.value)}
            placeholder="http://192.168.1.50:8000"
            hint="Basisadresse des Bambuddy-Servers inklusive Port."
          />
          <TextField
            label="API-Key"
            type="password"
            autoComplete="new-password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={s.backend_api_key_set ? 'API-Key gesetzt \u2013 leer lassen zum Behalten' : 'API-Key aus Bambuddy'}
            hint="Wird auf dem Gerät gespeichert. Leer lassen, um den aktuellen Key zu behalten."
          />
        </div>
        <div className="sd-printer-actions">
          <Button icon={<Server size={16} />} loading={backendSaving} disabled={!backendUrl.trim() || backendSaving} onClick={() => void saveBackend()}>
            Bambuddy-Verbindung speichern
          </Button>
        </div>
        {s.status_message && s.backend_state !== 'registered' && (
          <p className="field-hint">{s.status_message}</p>
        )}
      </Card>

      {s.label_printer?.present && (
        <Card
          eyebrow="LABELPRINTER"
          title="Etikettendrucker"
          subtitle="Netzwerkadresse, Bandbreite und Bambuddy-Vorlage des konfigurierten Etikettendruckers. Die Werte werden auf dem SpoolBuddy gespeichert und überschreiben die Werte aus der Firmware-Konfiguration."
          action={<Badge tone="accent" dot>{s.label_printer.name || 'Labelprinter'}</Badge>}
        >
          <div className="sd-form-grid">
            {s.label_printer.host_configurable && (
              <TextField
                label="IP-Adresse / Hostname"
                value={lpHost}
                onChange={(e) => setLpHost(e.target.value)}
                placeholder="0.0.0.0"
                hint="Adresse des Netzwerkdruckers (z. B. Brother QL oder LabelBuddy). Standard ist 0.0.0.0 bis eine Adresse gesetzt ist. Der Port bleibt aus der Firmware-Konfiguration."
                autoComplete="off"
                spellCheck={false}
              />
            )}
            {s.label_printer.media_configurable && (
              <div className="field">
                <label className="field-label" htmlFor="sb-lp-media">
                  Bandbreite (mm)
                </label>
                <select
                  id="sb-lp-media"
                  className="input"
                  value={lpMedia}
                  onChange={(e) => setLpMedia(Number(e.target.value))}
                >
                  {[12, 29, 38, 50, 54, 62].map((mm) => (
                    <option key={mm} value={mm}>{mm} mm</option>
                  ))}
                </select>
                <p className="field-hint">Muss zum eingelegten Endlosband passen, sonst meldet der Drucker einen Fehler.</p>
              </div>
            )}
            <div className="field">
              <label className="field-label" htmlFor="sb-lp-template">
                Vorlage
              </label>
              <select
                id="sb-lp-template"
                className="input"
                value={lpTemplate}
                onChange={(e) => setLpTemplate(e.target.value)}
              >
                {LABEL_TEMPLATE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              <p className="field-hint">
                Dieselben Einzeletiketten-Vorlagen wie in Bambuddy, inklusive Roll (Labelprinter-Band) mit dem
                eingelegten Band als Breite (A4-/Letter-Bögen sind für den Etikettendrucker nicht geeignet). Eine zu
                breite Vorlage wird beim Druck als „Label didn't fit“ abgelehnt.
              </p>
            </div>
            {lpTemplate === 'roll' && (
              <TextField
                label="Etikettenlänge (mm)"
                type="number"
                min={ROLL_LENGTH_MIN}
                max={ROLL_LENGTH_MAX}
                step={1}
                value={lpRollLength}
                onChange={(e) => setLpRollLength(e.target.value)}
                hint={`Länge entlang des Bands, ${ROLL_LENGTH_MIN}–${ROLL_LENGTH_MAX} mm (Standard 30 mm).`}
                autoComplete="off"
              />
            )}
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <span className="field-label">Etikettfelder</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', paddingTop: 4 }}>
                {LABEL_FIELD_OPTIONS.map((f) => (
                  <label key={f.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                    <input
                      type="checkbox"
                      checked={lpFields.includes(f.id)}
                      onChange={(e) => {
                        setLpFields((prev) => {
                          const next = e.target.checked
                            ? [...prev, f.id]
                            : prev.filter((x) => x !== f.id);
                          return LABEL_FIELD_OPTIONS.map((o) => o.id).filter((id) => next.includes(id));
                        });
                      }}
                    />
                    <span>{f.label}</span>
                  </label>
                ))}
              </div>
              <p className="field-hint">
                Dieselben Felder wie in Bambuddy. Keine Auswahl nutzt Bambuddys Standardfelder (Marke, Material, Farbcode,
                Name, Lagerort, QR-Code, Spulen-ID). Die Reihenfolge auf dem Etikett bestimmt die Vorlage.
              </p>
            </div>
          </div>
          <div className="sd-printer-actions">
            <Button
              icon={<Save size={16} />}
              loading={lpSaving}
              disabled={lpSaving}
              onClick={() => void saveLabelPrinter()}
            >
              Labelprinter speichern
            </Button>
          </div>
          <p className="field-hint">
            Vorlage und Bandbreite müssen zusammenpassen: <code>box_62x29</code> braucht ein 62-mm-Band (oder breiter),
            <code>box_40x30</code> passt auf 50, 54 und 62 mm. Änderungen gelten ab dem nächsten Druck.
          </p>
        </Card>
      )}

      <Card
        eyebrow="ZEIT"
        title="Zeitzone"
        subtitle="Zeitzone für die Uhrzeit im Header und die geschätzte Endzeit auf der Startseite. Sommer-/Winterzeit wird automatisch berücksichtigt."
        action={<Badge tone="accent" dot>{timezone}</Badge>}
      >
        <div className="sd-form-grid">
          <div className="field">
            <label className="field-label" htmlFor="sb-timezone">Zeitzone</label>
            <select
              id="sb-timezone"
              className="input"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {!TIMEZONE_OPTIONS.includes(timezone) && <option value={timezone}>{timezone}</option>}
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
            <p className="field-hint">Wird sofort angewendet (ohne Neustart) und im Gerät gespeichert.</p>
          </div>
        </div>
        <div className="sd-printer-actions">
          <Button icon={<Save size={16} />} loading={tzSaving} disabled={!timezone || tzSaving} onClick={() => void saveTimezone()}>
            Zeitzone speichern
          </Button>
        </div>
      </Card>

      <div className="two-col">
        <Card eyebrow="SYSTEM" title="Gerät & Version" action={<Badge tone="accent">v{m.project_version || m.firmware}</Badge>}>
          <div className="meta-grid">
            <MetaRow label="Firmware" value={m.firmware} />
            <MetaRow label="Projektversion" value={m.project_version || '—'} />
            <MetaRow label="ESPHome" value={m.esphome_version} />
            <MetaRow label="Build" value={m.build} mono />
            <MetaRow label="Prozessor" value={m.chip} />
            <MetaRow label="MAC-Adresse" value={m.mac} mono />
            <MetaRow label="Hostname" value={`${m.hostname}.local`} mono />
            <MetaRow label="Laufzeit" value={formatUptime(m.uptime_s)} />
          </div>
          <div className="sd-feature-row">
            <Badge tone={m.has_nfc ? 'accent' : 'muted'} dot>NFC {m.has_nfc ? 'konfiguriert' : 'nicht vorhanden'}</Badge>
            <Badge tone={m.has_scale ? 'accent' : 'muted'} dot>Waage {m.has_scale ? 'konfiguriert' : 'nicht vorhanden'}</Badge>
            <Badge tone={m.has_speaker ? 'accent' : 'muted'} dot>Lautsprecher {m.has_speaker ? 'konfiguriert' : 'nicht vorhanden'}</Badge>
          </div>
        </Card>

        <Card eyebrow="RESSOURCEN" title="Speicher & Netzwerk">
          <div className="res-list">
            <div className="res-row">
              <div className="res-head">
                <span><Cpu size={14} /> Interner RAM</span>
                <span className="mono small">{formatBytes(heapUsed)} / {formatBytes(m.heap_total)}</span>
              </div>
              <ProgressBar value={heapUsed} max={m.heap_total} tone={heapUsed / m.heap_total > 0.85 ? 'warning' : 'accent'} />
            </div>
            {m.psram_total > 0 && (
              <div className="res-row">
                <div className="res-head">
                  <span><HardDrive size={14} /> PSRAM</span>
                  <span className="mono small">{formatBytes(psramUsed)} / {formatBytes(m.psram_total)}</span>
                </div>
                <ProgressBar value={psramUsed} max={m.psram_total} tone={psramUsed / m.psram_total > 0.85 ? 'warning' : 'accent'} />
              </div>
            )}
            <div className="res-row">
              <div className="res-head">
                <span><Server size={14} /> Backend</span>
                <span className="mono small">{s.backend_state === 'registered' ? 'verbunden' : s.backend_state}</span>
              </div>
            </div>
            <div className="res-row">
              <div className="res-head">
                <span><FileUp size={14} /> Web-Build</span>
                <span className="mono small">{m.web_build}</span>
              </div>
            </div>
          </div>
          <div className="meta-grid">
            <MetaRow label="WLAN" value={m.wifi_connected ? m.wifi_ssid || 'Verbunden' : m.ap_active ? 'Hotspot' : 'Getrennt'} />
            <MetaRow label="IP-Adresse" value={m.ip || m.ap_ip || '—'} mono />
            <MetaRow label="Signal" value={m.wifi_connected ? `${m.wifi_rssi} dBm` : '—'} />
            <MetaRow label="Hotspot" value={m.ap_active ? `Aktiv · ${m.ap_ip || '192.168.4.1'}` : 'Inaktiv'} />
          </div>
        </Card>
      </div>

      {twActive && (
        <Card
          eyebrow="NFC"
          title="Tag-Schreiben"
          subtitle="Status des aktuellen Schreibvorgangs."
          action={<Badge tone={tw.stage === 'failed' ? 'danger' : tw.stage === 'done' ? 'accent' : 'warning'} dot>{tw.stage}</Badge>}
        >
          <Callout
            tone={tw.stage === 'failed' ? 'danger' : tw.stage === 'done' ? 'success' : 'info'}
            title={
              tw.stage === 'requesting'
                ? 'Anfrage läuft …'
                : tw.stage === 'waiting'
                  ? tw.on_scale
                    ? 'Warte auf NFC-Tag auf der Waage …'
                    : 'Warte auf NFC-Tag …'
                  : tw.stage === 'writing'
                    ? 'Tag wird beschrieben …'
                    : tw.stage === 'done'
                      ? tw.erase
                        ? 'Tag gelöscht'
                        : 'Tag geschrieben'
                      : 'Tag-Schreiben fehlgeschlagen'
            }
          >
            {tw.spool_id > 0 && <div>Spule #{tw.spool_id}</div>}
            {tw.message && <div>{tw.message}</div>}
            <div className="hero-actions">
              {(tw.stage === 'requesting' || tw.stage === 'waiting' || tw.stage === 'writing') && (
                <Button size="sm" variant="ghost" icon={<Tag size={14} />} onClick={() => void k.act('/api/actions/tag-write-cancel', {}, 'Tag-Schreiben abgebrochen')}>
                  Abbrechen
                </Button>
              )}
              {(tw.stage === 'done' || tw.stage === 'failed') && (
                <Button size="sm" variant="outline" onClick={() => void k.act('/api/actions/tag-write-dismiss', {}, 'Ausgeblendet')}>
                  OK
                </Button>
              )}
            </div>
          </Callout>
        </Card>
      )}

      <div className="two-col">
        <Card eyebrow="WARTUNG" title="Gerät neu starten" subtitle="Beendet WLAN-, NFC- und Backend-Verbindungen und startet das SpoolBuddy neu. Einstellungen bleiben erhalten.">
          <div className="danger-actions">
            <Button variant="outline" icon={<RotateCcw size={16} />} onClick={() => setRebootOpen(true)}>
              Neustart
            </Button>
          </div>
          <p className="field-hint">Nach dem Neustart ist das Gerät für einige Sekunden nicht erreichbar und verbindet sich danach automatisch wieder.</p>
        </Card>

        <Card eyebrow="FIRMWARE-UPDATES" title="GitHub-Release & lokales OTA" subtitle="Update direkt aus dem GitHub-Release oder per lokaler .bin-Datei – ohne USB-Kabel.">
          <div className="rel-row">
            <div className="rel-versions">
              <div className="rel-version">
                <span className="field-label">Installiert</span>
                <strong>{currentVer || '—'}</strong>
              </div>
              <div className="rel-version">
                <span className="field-label">Neuestes Release</span>
                <strong className="tone-text-accent">{gh ? gh.latest : ghPhase === 'checking' ? 'Prüfe …' : '—'}</strong>
              </div>
              {gh && ghPhase !== 'checking' && (
                <Badge tone={gh.update ? 'warning' : 'accent'} dot>
                  {gh.update ? 'Update verfügbar' : 'Aktuell'}
                </Badge>
              )}
            </div>
            {ghError && <Callout tone="danger" title="GitHub-Update nicht möglich">{ghError}</Callout>}
            {ghPhase === 'done' && (
              <Callout tone="success" title="Update abgeschlossen">
                Die Firmware wurde geschrieben und das Gerät startet neu. Einstellungen, Kalibrierung und Zugangsdaten bleiben erhalten.
              </Callout>
            )}
          </div>
          <div className="hero-actions">
            <Button variant="outline" size="sm" icon={<RefreshCw size={14} />} onClick={() => void checkGh()} loading={ghPhase === 'checking'} disabled={ghBusy || upBusy}>
              Release prüfen
            </Button>
            <Button icon={<CloudDownload size={16} />} onClick={() => void installGh()} loading={ghBusy} disabled={ghBusy || upBusy || !gh || !gh.update}>
              {ghBusy ? 'Update läuft …' : gh?.update ? `Version ${gh.latest} installieren` : 'Kein Update verfügbar'}
            </Button>
          </div>
          <div style={{ marginTop: 18 }}>
            <div className="field-label" style={{ marginBottom: 8 }}>Lokale Firmware (.ota.bin oder .bin)</div>
            <div className="ota-file-row">
              <input
                className="ota-file-input"
                type="file"
                accept=".bin,application/octet-stream"
                disabled={ghBusy || upBusy}
                onChange={(e) => {
                  setUpFile(e.target.files?.[0] ?? null);
                  setUpError(null);
                  if (upPhase === 'done' || upPhase === 'error') {
                    setUpPhase('idle');
                    setUpPct(0);
                  }
                }}
              />
              <Button icon={<FileUp size={16} />} onClick={uploadLocal} loading={upBusy} disabled={ghBusy || upBusy || !upFile}>
                {upBusy ? `Upload läuft … ${upPct}%` : 'Firmware hochladen'}
              </Button>
            </div>
            {upBusy && (
              <div className="ota-progress">
                <div className="slider-head">
                  <span className="field-label">Firmware wird übertragen … {upPct}%</span>
                  <span className="slider-value">{upPct}%</span>
                </div>
                <ProgressBar value={upPct} tone="accent" />
              </div>
            )}
            {upError && <Callout tone="danger" title="Update fehlgeschlagen">{upError}</Callout>}
            {upPhase === 'done' && (
              <Callout tone="success" title="Update abgeschlossen">
                Die Firmware wurde geschrieben und das Gerät startet neu. Einstellungen, Kalibrierung und Zugangsdaten bleiben erhalten.
              </Callout>
            )}
          </div>
          <div className="help-grid" style={{ marginTop: 18 }}>
            <div className="help-item">
              <span className="help-icon"><Database size={16} /></span>
              <div>
                <strong>ESPHome / Home Assistant</strong>
                <span className="muted small">Neue Firmware wird über das ESPHome-Dashboard, die ESPHome-CLI oder Home Assistant OTA eingespielt. Die Projektversion steht in <code>espoolbuddy/version.yaml</code>.</span>
              </div>
            </div>
            <div className="help-item">
              <span className="help-icon"><Tag size={16} /></span>
              <div>
                <strong>Web-Oberfläche</strong>
                <span className="muted small">Die Weboberfläche ist als gzip-komprimiertes Asset-Bundle in der Firmware eingebettet und wird mit jedem Firmware-Build aktualisiert.</span>
              </div>
            </div>
          </div>
          <Callout tone="info" title="ESPHome-OTA bleibt verfügbar">
            Zusätzlich zu GitHub-Release und lokalem Upload kannst du das SpoolBuddy weiterhin über ESPHome-Dashboard, ESPHome-CLI oder Home Assistant aktualisieren. Einstellungen, Kalibrierung und Zugangsdaten bleiben bei jedem OTA-Update erhalten.
          </Callout>
        </Card>
      </div>

      <Modal
        open={rebootOpen}
        title="SpoolBuddy neu starten?"
        onClose={() => setRebootOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRebootOpen(false)}>
              Abbrechen
            </Button>
            <Button
              icon={<RotateCcw size={16} />}
              onClick={() => {
                setRebootOpen(false);
                void k.act('/api/actions/reboot', {}, 'Neustart wird durchgeführt …');
              }}
            >
              Jetzt neu starten
            </Button>
          </>
        }
      >
        <p>Das SpoolBuddy ist für einige Sekunden nicht erreichbar. Die Web-Oberfläche verbindet sich danach automatisch wieder.</p>
      </Modal>
    </>
  );
}
