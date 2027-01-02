import { ArrowLeftRight, Cloud, Database, Nfc, Plug, Printer, Scale, Server, Wifi, WifiOff } from 'lucide-react';
import { backendLabel, formatGrams, formatUptime } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';
import { SpoolBuddyDisplayPreview } from './SpoolBuddyDisplayPreview';
import { Badge, Spinner } from './ui';

export function ConnectionPill() {
  const k = useSpoolBuddy();
  if (k.mode === 'demo') return <Badge tone="warning" dot>DEMO-MODUS</Badge>;
  if (!k.connected) return <Badge tone="danger" dot>GETRENNT</Badge>;
  return <Badge tone="accent" dot>{k.mode === 'remote' ? 'REMOTE ONLINE' : 'SPOOLBUDDY ONLINE'}</Badge>;
}

/** Sticky right-hand live status rail (also used in the mobile drawer). */
export function SpoolBuddyRail({ compact = false }: { compact?: boolean }) {
  const k = useSpoolBuddy();
  const s = k.status;
  if (!s) {
    return (
      <aside className={`preview-card card ${compact ? 'is-compact' : ''}`} aria-label="SpoolBuddy-Status">
        <div className="preview-placeholder">
          <Spinner size={26} />
        </div>
      </aside>
    );
  }

  const m = s.meta;
  const backendTone = s.backend_state === 'registered' ? 'accent' : s.backend_state === 'connecting' ? 'warning' : s.backend_state === 'error' ? 'danger' : 'muted';
  const scaleOk = s.weight.has_scale && s.weight.ok;
  const printer = s.printers.find((p) => p.id === s.selected_printer_id) || s.printers[s.selected_printer_idx];
  const printerTone = s.printer_connected ? 'accent' : s.printer ? 'warning' : 'danger';
  const trayCount = s.ams_units.reduce((n, u) => n + u.trays.filter((t) => t.spool_id > 0).length, 0);
  const amsUnitList = s.ams_units.filter((u) => !u.is_vt);
  const extUnitCount = s.ams_units.filter((u) => u.is_vt).length;
  const amsAssigned = amsUnitList.reduce((n, u) => n + u.trays.filter((t) => t.spool_id > 0).length, 0);
  const extAssigned = s.ams_units.reduce((n, u) => n + (u.is_vt ? u.trays.filter((t) => t.spool_id > 0).length : 0), 0);
  const addr = m.ip || m.ap_ip || '—';

  return (
    <aside className={`preview-card card ${compact ? 'is-compact' : ''}`} aria-label="SpoolBuddy-Status">
      <header className="preview-head">
        <div>
          <div className="preview-kicker">LIVE-STATUS</div>
          <div className="preview-title">{compact ? 'Status' : 'SpoolBuddy-Status'}</div>
        </div>
        <ConnectionPill />
      </header>

      <SpoolBuddyDisplayPreview status={s} />
      <div className="preview-divider" />

      <div className="gw-flow" aria-label="Verbindungsweg">
        <div className={`gw-node ${s.printer_connected ? 'is-on' : s.health.backend ? 'is-mid' : 'is-off'}`}>
          <span className="gw-node-icon"><Printer size={18} /></span>
          <span className="gw-node-copy">
            <strong>{printer?.name || 'Kein Drucker'}</strong>
            <span>{s.printer_connected ? 'Drucker online' : s.health.backend ? 'Nicht verbunden' : 'Backend getrennt'}</span>
          </span>
        </div>
        <div className="gw-link-line" aria-hidden="true">
          <span className={`gw-link-dot ${s.health.backend ? 'is-on' : ''}`} />
          <ArrowLeftRight size={14} />
          <span className={`gw-link-dot ${s.printer_connected ? 'is-on' : ''}`} />
        </div>
        <div className="gw-node is-on">
          <span className="gw-node-icon"><Server size={18} /></span>
          <span className="gw-node-copy">
            <strong>SpoolBuddy</strong>
            <span>{m.hostname} · {addr}</span>
          </span>
        </div>
      </div>

      <div className="gw-status-row">
        <div className="gw-status-tile">
          <span className="gw-tile-label">BACKEND</span>
          <strong className={`gw-tile-value tone-text-${backendTone}`}>{backendLabel(s.backend_state)}</strong>
          <span className="gw-tile-sub">
            <Cloud size={13} /> {s.printer_connected ? 'Drucker online' : 'Drucker offline'}
          </span>
        </div>
        <div className="gw-status-tile">
          <span className="gw-tile-label">WAAGE</span>
          <strong className="gw-tile-value">{scaleOk ? formatGrams(s.weight.grams) : s.weight.has_scale ? 'Offline' : 'Keine'}</strong>
          <span className="gw-tile-sub">
            <Scale size={13} /> {scaleOk ? (s.weight.stable ? 'Stabil' : 'Wackelt …') : s.weight.has_scale ? 'Keine Daten' : 'Nicht konfiguriert'}
          </span>
        </div>
      </div>

      <div className="preview-divider" />

      <div className="gw-service-list">
        <div className="gw-service-row">
          <span className="gw-service-icon"><Nfc size={15} /></span>
          <span className="gw-service-copy">
            <strong>NFC-Leser</strong>
            <span>{s.nfc_state_present ? (s.spool_selected ? s.current_filament.spool_name || 'Spule erkannt' : `Tag ${s.last_tag_uid || 'erkannt'}`) : 'Kein Tag aufgelegt'}</span>
          </span>
          <Badge tone={s.nfc_state_present ? 'accent' : 'neutral'}>{s.nfc_state_present ? 'TAG' : '—'}</Badge>
        </div>
        <div className="gw-service-row">
          <span className="gw-service-icon"><Database size={15} /></span>
          <span className="gw-service-copy">
            <strong>Inventar &amp; AMS</strong>
            <span>{s.inventory_count} Spulen · {amsAssigned} in AMS{extUnitCount > 0 ? ` · ${extAssigned} Ext` : ''}</span>
          </span>
          <Badge tone="neutral">{amsUnitList.filter((u) => u.trays.length > 0).length} AMS{extUnitCount > 0 ? ` + ${extUnitCount} Ext` : ''}</Badge>
        </div>
        <div className="gw-service-row">
          <span className="gw-service-icon"><Plug size={15} /></span>
          <span className="gw-service-copy">
            <strong>Lager &amp; Steckdosen</strong>
            <span>{s.storage_locations.length} Lagerorte · {s.plugs.length} Steckdosen</span>
          </span>
          <Badge tone={s.plugs.some((p) => p.on) ? 'accent' : 'neutral'}>{s.plugs.filter((p) => p.on).length} an</Badge>
        </div>
        <div className="gw-service-row">
          <span className="gw-service-icon">{m.wifi_connected ? <Wifi size={15} /> : <WifiOff size={15} />}</span>
          <span className="gw-service-copy">
            <strong>Netzwerk</strong>
            <span>{m.wifi_connected ? `${m.wifi_ssid || 'WLAN'} · ${m.wifi_rssi} dBm` : m.ap_active ? 'Hotspot-Modus' : 'Getrennt'}</span>
          </span>
          <Badge tone={m.wifi_connected ? 'accent' : m.ap_active ? 'warning' : 'danger'}>{m.wifi_connected ? 'WLAN' : m.ap_active ? 'AP' : 'OFF'}</Badge>
        </div>
      </div>

      <div className="preview-divider" />

      <div className="gw-mini-meta">
        <div>
          <span>Adresse</span>
          <strong className="mono">{addr}</strong>
        </div>
        <div>
          <span>Hostname</span>
          <strong className="mono">{m.hostname}.local</strong>
        </div>
        <div>
          <span>Firmware</span>
          <strong>{m.project_version ? `v${m.project_version}` : m.firmware}</strong>
        </div>
        <div>
          <span>Laufzeit</span>
          <strong>{formatUptime(m.uptime_s)}</strong>
        </div>
      </div>

      <p className="preview-note">
        {k.mode === 'demo'
          ? 'Live-Simulation im Browser. Über „Gerät verbinden“ spiegelst du ein echtes SpoolBuddy.'
          : 'Spiegelt den Zustand deines BambuTagger-SpoolBuddy in Echtzeit.'}
      </p>
    </aside>
  );
}
