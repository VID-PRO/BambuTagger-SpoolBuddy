import { useState } from 'react';
import { Cpu, Database, FileUp, HardDrive, RefreshCw, RotateCcw, Server, Tag } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, Modal, ProgressBar } from '../components/ui';
import { formatBytes, formatUptime } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';

export function SystemPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const [rebootOpen, setRebootOpen] = useState(false);

  if (!s) return <PageLoading />;
  const m = s.meta;
  const heapUsed = Math.max(0, m.heap_total - m.heap_free);
  const psramUsed = Math.max(0, m.psram_total - m.psram_free);
  const tw = s.tag_write;
  const twActive = tw.stage !== 'none';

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

        <Card eyebrow="FIRMWARE-UPDATES" title="Aktualisierung über ESPHome" subtitle="Das SpoolBuddy wird als ESPHome-Gerät gebaut und aktualisiert.">
          <div className="help-grid">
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
          <Callout tone="info" title="Hinweis">
            Ein manuelles Firmware-Upload ist in dieser Web-Oberfläche nicht enthalten; nutze dafür ESPHome oder Home Assistant. Einstellungen, Kalibrierung und Zugangsdaten bleiben bei einem OTA-Update erhalten.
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
