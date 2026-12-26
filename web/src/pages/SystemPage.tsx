import { useEffect, useState } from 'react';
import { CloudDownload, Cpu, Database, FileUp, HardDrive, Plus, RefreshCw, RotateCcw, Save, Search, Server, Tag, Trash2 } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, Modal, ProgressBar, TextField } from '../components/ui';
import { formatBytes, formatUptime } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';
import { TIMEZONE_OPTIONS } from '../lib/timezones';

const buddyHost = (url: string) => url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');

// Discovered devices are saved by their mDNS name (e.g. "bambutagger-buddysearch.local").
// Keep a non-default port from the probed host; fall back to the IP/host only when no
// mDNS hostname was resolved.
const discoveredBuddyHost = (d: { host: string; hostname: string }) => {
  if (!d.hostname) return buddyHost(d.host);
  const portMatch = d.host.match(/:(\d+)$/);
  const port = portMatch && portMatch[1] !== '80' ? `:${portMatch[1]}` : '';
  return `${buddyHost(d.hostname)}${port}`;
};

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
  const [buddyUrls, setBuddyUrls] = useState<string[]>(['']);
  const [buddySaving, setBuddySaving] = useState(false);
  const [scanRequested, setScanRequested] = useState(false);
  const [timezone, setTimezone] = useState('Europe/Berlin');
  const [tzSaving, setTzSaving] = useState(false);
  const storedBuddyUrls = s?.buddysearch_urls ?? (s?.buddysearch_url ? [s.buddysearch_url] : []);
  const storedBuddyKey = storedBuddyUrls.map(buddyHost).join('\n');

  useEffect(() => {
    if (s?.backend_url) setBackendUrl(s.backend_url);
  }, [s?.backend_url]);

  useEffect(() => {
    setBuddyUrls(storedBuddyKey ? storedBuddyKey.split('\n') : ['']);
  }, [storedBuddyKey]);

  useEffect(() => {
    if (s?.timezone) setTimezone(s.timezone);
  }, [s?.timezone]);

  if (!s) return <PageLoading />;
  const m = s.meta;
  const heapUsed = Math.max(0, m.heap_total - m.heap_free);
  const psramUsed = Math.max(0, m.psram_total - m.psram_free);
  const tw = s.tag_write;
  const twActive = tw.stage !== 'none';

  const apiBase = k.backend?.baseUrl ?? '';
  const discovery = s.buddysearch_discovery;
  const discoveryRunning = scanRequested || Boolean(discovery?.running);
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

  const saveBuddySearch = async () => {
    if (buddyUrls.length > 8) {
      k.toast('Maximal 8 BuddySearch-Geräte werden unterstützt.', 'error');
      return;
    }
    const hosts = buddyUrls.map(buddyHost).filter(Boolean);
    if (hosts.some((h) => /[\s/?#@]/.test(h) || h.includes('://'))) {
      k.toast('Bitte nur Hostname oder IP-Adresse angeben (ohne Pfad).', 'error');
      return;
    }
    if (new Set(hosts).size !== hosts.length) {
      k.toast('Jede BuddySearch-Adresse darf nur einmal vorkommen.', 'error');
      return;
    }
    const urls = hosts.map((h) => `http://${h}`);
    setBuddySaving(true);
    const ok = await k.act(
      '/api/actions/buddysearch-config',
      { urls },
      urls.length === 0
        ? 'BuddySearch-Weiterleitung deaktiviert'
        : urls.length === 1
          ? 'BuddySearch-Ziel gespeichert'
          : `${urls.length} BuddySearch-Ziele gespeichert`,
    );
    if (ok) setBuddyUrls(hosts.length ? hosts : ['']);
    setBuddySaving(false);
  };

  const scanBuddySearch = async () => {
    setScanRequested(true);
    await k.act('/api/actions/buddysearch-scan', {}, 'Suche nach BuddySearch-Geräten gestartet');
    setScanRequested(false);
  };

  const addBuddySearchHost = (host: string) => {
    const h = buddyHost(host);
    if (!h) return;
    setBuddyUrls((list) => {
      const cleaned = list.map((u) => u.trim()).filter(Boolean);
      if (cleaned.length >= 8) return cleaned.length ? cleaned : [''];
      if (cleaned.some((u) => buddyHost(u).toLowerCase() === h.toLowerCase())) {
        return cleaned.length ? cleaned : [''];
      }
      cleaned.push(h);
      return cleaned;
    });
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

      <Card
        eyebrow="BUDDYSEARCH"
        title="Regal-Markierung"
        subtitle="Die Suche im Inventory leitet die gefundenen Spulen an bis zu 8 BuddySearch-Geräte weiter. Jedes Gerät markiert nur die Spulen auf seinen eigenen Regalen."
        action={
          <Badge tone={buddyUrls.some((u) => u.trim()) ? 'accent' : 'muted'} dot>
            {buddyUrls.some((u) => u.trim()) ? 'Weiterleitung aktiv' : 'Deaktiviert'}
          </Badge>
        }
      >
        <div className="buddy-urls">
          {buddyUrls.map((url, i) => (
            <div className="buddy-url-row" key={i}>
              <TextField
                label={`BuddySearch-Host ${i + 1}`}
                value={url}
                onChange={(e) => {
                  const value = e.target.value;
                  setBuddyUrls((list) => list.map((item, idx) => (idx === i ? value : item)));
                }}
                placeholder="bambutagger-buddysearch.local"
                autoComplete="off"
                spellCheck={false}
              />
              <Button
                variant="outline"
                icon={<Trash2 size={15} />}
                aria-label={`BuddySearch-Host ${i + 1} entfernen`}
                title="Entfernen"
                onClick={() =>
                  setBuddyUrls((list) =>
                    list.length <= 1 ? [''] : list.filter((_, idx) => idx !== i),
                  )
                }
              />
            </div>
          ))}
        </div>
        <div className="sd-printer-actions">
          <Button
            variant="outline"
            icon={<Search size={15} />}
            loading={discoveryRunning}
            disabled={discoveryRunning}
            onClick={() => void scanBuddySearch()}
          >
            BuddySearch-Geräte suchen
          </Button>
          <Button
            variant="outline"
            icon={<Plus size={15} />}
            disabled={buddyUrls.length >= 8}
            onClick={() => setBuddyUrls((list) => [...list, ''])}
          >
            Weiteres Gerät hinzufügen
          </Button>
          <Button
            icon={<Save size={16} />}
            loading={buddySaving}
            disabled={buddySaving}
            onClick={() => void saveBuddySearch()}
          >
            BuddySearch-Ziele speichern
          </Button>
        </div>
        <p className="field-hint">
          Nur Hostname oder IP-Adresse der BuddySearch-Geräte, z. B. <code>192.168.1.125</code> oder{' '}
          <code>bambutagger-buddysearch.local</code>; <code>http://</code> wird automatisch ergänzt (Port 80).
          Die Suche sendet die aktuell gefundenen Spulen-IDs per <code>POST /api/search</code> an alle
          eingetragenen Geräte; leerst du die Suche, wird die Markierung auf allen Geräten aufgehoben.
          Eine leere Liste deaktiviert die Weiterleitung.
        </p>
        {discovery && (discovery.running || discovery.done || discovery.results.length > 0 || discovery.message) && (
          <div className="discovery-panel">
            {discovery.running ? (
              <p className="field-hint">
                Suche läuft … BuddySearch-Geräte werden per mDNS im lokalen Netzwerk gesucht und über{' '}
                <code>/api/meta</code> geprüft.
              </p>
            ) : (
              <>
                {discovery.message && <p className="field-hint">{discovery.message}</p>}
                {discovery.results.length > 0 && (
                  <div className="discovery-list">
                    {discovery.results.map((d) => {
                      const host = buddyHost(d.host);
                      const importHost = discoveredBuddyHost(d);
                      const already = buddyUrls.some((u) => {
                        const bu = buddyHost(u).toLowerCase();
                        if (!bu) return false;
                        return (
                          bu === host.toLowerCase() ||
                          bu === importHost.toLowerCase() ||
                          (d.ip && bu === d.ip.toLowerCase()) ||
                          (d.hostname && bu === buddyHost(d.hostname).toLowerCase())
                        );
                      });
                      const full = buddyUrls.map((u) => u.trim()).filter(Boolean).length >= 8;
                      const meta = [
                        d.ip && d.ip !== d.hostname ? d.ip : host,
                        d.version ? `v${d.version}` : '',
                        d.chip,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <div className="discovery-row" key={`${d.host}-${d.mac}`}>
                          <div className="discovery-info">
                            <strong>{d.hostname || d.host}</strong>
                            <span className="discovery-meta">{meta}</span>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            icon={<Plus size={14} />}
                            disabled={already || full || !importHost}
                            onClick={() => addBuddySearchHost(importHost)}
                          >
                            {already ? 'Bereits eingetragen' : full ? 'Max. 8 Geräte' : 'Hinzufügen'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {discovery.results.length > 0 && (
                  <p className="field-hint">
                    Gefundene Geräte werden mit ihrem mDNS-Namen (z. B. <code>…local</code>) übernommen; falls kein
                    mDNS-Name aufgelöst wurde, mit IP-Adresse.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </Card>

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
