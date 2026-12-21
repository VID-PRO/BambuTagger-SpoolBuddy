import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  Database,
  Link2,
  Nfc,
  Printer,
  RefreshCw,
  Scale,
  Tag,
  Unlink,
} from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, ProgressBar } from '../components/ui';
import { backendLabel, formatGrams, formatTemp, formatUptime, normalizeHex, stateLabelDe } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';

function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'accent' | 'warning' | 'danger';
}) {
  return (
    <div className="stat-tile">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${tone ? `tone-text-${tone}` : ''}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

const TAG_STATE_LABEL: Record<string, string> = {
  none: 'Kein Tag-Status',
  matches: 'Tag passt zur Spule',
  differs: 'Tag weicht von der Spule ab',
  needs_rewrite: 'Tag sollte neu geschrieben werden',
  older_format: 'Ältere Tag-Version erkannt',
};

export function OverviewPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const inv = k.inventory?.inventory_spools ?? [];
  const [refWeight, setRefWeight] = useState('500');
  const [linkSpoolId, setLinkSpoolId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!s) return;
    if (s.nfc_scan_generation && inv.length > 0 && !linkSpoolId) {
      // keep selection empty; the user picks a spool explicitly
    }
  }, [s?.nfc_scan_generation, inv.length, linkSpoolId]);

  if (!s) return <PageLoading />;

  const m = s.meta;
  const w = s.weight;
  const scaleOk = w.has_scale && w.ok;
  const backendTone = s.backend_state === 'registered' ? 'accent' : s.backend_state === 'connecting' ? 'warning' : s.backend_state === 'error' ? 'danger' : 'muted';
  const cf = s.current_filament;
  const tf = s.tag_filament;
  const hasSpool = s.spool_selected || cf.spool_id > 0;
  const cfColor = normalizeHex(cf.color_hex);
  const tfColor = normalizeHex(tf.color_hex);
  const remaining = cf.label_weight_g > 0 ? Math.max(0, cf.label_weight_g - cf.weight_used_g) : 0;
  const printer = s.printers.find((p) => p.id === s.selected_printer_id) || s.printers[s.selected_printer_idx];
  const trayCount = s.ams_units.reduce((n, u) => n + u.trays.filter((t) => t.spool_id > 0).length, 0);
  const amsUnitCount = s.ams_units.filter((u) => !u.is_vt && u.trays.length > 0).length;
  const extUnitCount = s.ams_units.filter((u) => u.is_vt).length;
  const tw = s.tag_write;
  const twActive = tw.stage !== 'none';

  const run = async (key: string, fn: () => Promise<boolean>) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const tare = () => run('tare', () => k.act('/api/actions/tare', {}, 'Tarieren gestartet'));
  const calibrate = () => {
    const ref = Number(refWeight);
    if (!Number.isFinite(ref) || ref <= 0) {
      k.toast('Bitte ein Referenzgewicht größer 0 g eingeben.', 'error');
      return;
    }
    void run('cal', () => k.act('/api/actions/calibrate', { reference_weight_g: ref }, 'Kalibrierung gestartet'));
  };
  const refreshAll = () => run('refresh', () => k.act('/api/actions/refresh', {}, 'Aktualisierung angefordert'));
  const linkTag = () => {
    const id = Number(linkSpoolId);
    if (!Number.isFinite(id) || id <= 0) {
      k.toast('Bitte eine Spule auswählen.', 'error');
      return;
    }
    void run('link', () => k.act('/api/actions/link-tag', { spool_id: id }, 'Tag wird verknüpft'));
  };

  return (
    <>
      <PageHeader
        eyebrow="ÜBERSICHT"
        title={
          <>
            Dein SpoolBuddy. <span className="accent">Alles im Blick.</span>
          </>
        }
        lead="Live-Zustand von Backend, Waage, NFC-Leser und Drucker – mit direkten Aktionen für Tarieren, Tag-Verknüpfung und Spulenverwaltung."
        action={
          <Button variant="outline" icon={<RefreshCw size={15} />} onClick={() => void refreshAll()} loading={busy === 'refresh'}>
            Aktualisieren
          </Button>
        }
      />

      {s.awaiting_plate_clear && (
        <Callout tone="warning" title="Bauplatte muss bestätigt werden">
          Der Drucker wartet auf die Bestätigung, dass die Bauplatte geleert wurde.{' '}
          <span className="sd-inline-actions">
            <Button size="sm" icon={<CheckCircle2 size={14} />} onClick={() => void k.act('/api/actions/confirm-plate-clear', {}, 'Bauplatte bestätigt')}>
              Bestätigen
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void k.act('/api/actions/dismiss-plate-clear', {}, 'Popup ausgeblendet')}>
              Ignorieren
            </Button>
          </span>
        </Callout>
      )}

      {s.propose_archive && (
        <Callout tone="warning" title="Spule ist leer – archivieren?">
          Die gewogene Spule scheint leer zu sein.{' '}
          <span className="sd-inline-actions">
            <Button
              size="sm"
              onClick={() => {
                if (cf.spool_id > 0) void k.act('/api/actions/archive-spool', { spool_id: cf.spool_id }, 'Spule archiviert');
                else k.toast('Keine Spule ausgewählt.', 'error');
              }}
            >
              Archivieren
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void k.act('/api/actions/dismiss-archive', {}, 'Archivieren abgelehnt')}>
              Behalten
            </Button>
          </span>
        </Callout>
      )}

      {s.backend_state !== 'registered' && (
        <Callout tone={s.backend_state === 'error' ? 'danger' : 'warning'} title="Backend-Verbindung nicht aktiv">
          {s.backend_state === 'connecting'
            ? 'Das SpoolBuddy verbindet sich gerade mit Bambuddy.'
            : s.backend_state === 'error'
              ? 'Die Verbindung zu Bambuddy ist fehlgeschlagen. Prüfe Backend-URL und API-Key in der Konfiguration.'
              : 'Noch keine Verbindung zu Bambuddy. Prüfe WLAN und Backend-Konfiguration.'}
        </Callout>
      )}

      <Card className="hero-status">
        <div className="hero-status-top">
          <div>
            <div className="eyebrow">SPOOLBUDDY</div>
            <h2 className="hero-name">{m.hostname}</h2>
            <div className="muted small">
              {m.firmware} · ESPHome {m.esphome_version} · {m.ip || m.ap_ip || '—'}
            </div>
          </div>
          <div className="hero-status-right">
            <Badge tone={backendTone} dot>{backendLabel(s.backend_state)}</Badge>
          </div>
        </div>

        <div className="sd-health-row">
          <Badge tone={s.health.backend ? 'accent' : 'danger'} dot>Bambuddy</Badge>
          <Badge tone={s.health.printer ? 'accent' : 'muted'} dot>Drucker</Badge>
          <Badge tone={s.health.nfc ? 'accent' : 'danger'} dot>NFC</Badge>
          <Badge tone={s.health.scale ? 'accent' : 'muted'} dot>Waage</Badge>
          {s.status_message && <span className="sd-status-line">{s.status_message}</span>}
        </div>

        <div className="meta-grid">
          <MetaRow label="Drucker" value={printer ? `${printer.name}${printer.online ? '' : ' (offline)'}` : 'Kein Drucker ausgewählt'} />
          <MetaRow label="Hostname" value={`${m.hostname}.local`} mono />
          <MetaRow label="IP-Adresse" value={m.ip || m.ap_ip || '—'} mono />
          <MetaRow label="Drucker-Verbindung" value={s.printer_connected ? <Badge tone="accent" dot>Online</Badge> : <Badge tone="muted" dot>Offline</Badge>} />
        </div>
      </Card>

      <div className="stat-grid">
        <StatTile
          label="Waage"
          value={scaleOk ? formatGrams(w.grams) : '—'}
          sub={!w.has_scale ? 'Keine Waage konfiguriert' : w.ok ? (w.stable ? 'Stabil' : 'Wackelt …') : 'Keine Daten'}
          tone={scaleOk ? (w.stable ? 'accent' : 'warning') : undefined}
        />
        <StatTile
          label="NFC-Tag"
          value={s.nfc_state_present ? 'Erkannt' : 'Kein Tag'}
          sub={s.nfc_state_present ? s.last_tag_uid || 'UID unbekannt' : 'Tag auflegen'}
          tone={s.nfc_state_present ? 'accent' : undefined}
        />
        <StatTile label="AMS-Einheiten" value={`${amsUnitCount}${extUnitCount > 0 ? ` + ${extUnitCount} Ext` : ''}`} sub={`${trayCount} Spulen zugewiesen`} />
        <StatTile label="Inventar" value={String(s.inventory_count)} sub={`${s.storage_locations.length} Lagerorte`} />
        <StatTile label="Druckauftrag" value={s.printer_connected ? `${Math.round(s.printer.print_progress)} %` : '—'} sub={s.printer_connected ? (s.printer.print_job || stateLabelDe(s.printer.print_state)) : 'Drucker offline'} />
        <StatTile label="Steckdosen" value={`${s.plugs.filter((p) => p.on).length} / ${s.plugs.length}`} sub="Eingeschaltet" />
        <StatTile label="Laufzeit" value={formatUptime(m.uptime_s)} sub="Seit dem letzten Start" />
        <StatTile label="Freier Heap" value={`${Math.round(m.heap_free / 1024)} KB`} sub={`von ${Math.round(m.heap_total / 1024)} KB`} tone={m.heap_free < 30000 ? 'warning' : undefined} />
      </div>

      <div className="two-col">
        <Card
          eyebrow="WAAGE"
          title="Gewicht & Kalibrierung"
          subtitle={w.has_scale ? 'Messwert der angeschlossenen Waage – tarieren oder mit Referenzgewicht kalibrieren.' : 'Für dieses Gerät ist keine Waage konfiguriert.'}
          action={<Badge tone={scaleOk ? (w.stable ? 'accent' : 'warning') : 'muted'} dot>{scaleOk ? (w.stable ? 'Stabil' : 'Wackelt') : w.has_scale ? 'Offline' : 'Keine'}</Badge>}
        >
          <div className="sd-weight-display">
            <span className="sd-weight-value">{scaleOk ? w.grams.toFixed(1) : '—'}</span>
            <span className="sd-weight-unit">g</span>
          </div>
          <div className="hero-actions">
            <Button icon={<Scale size={16} />} onClick={() => void tare()} loading={busy === 'tare'} disabled={!w.has_scale}>
              Tarieren
            </Button>
            <span className="muted small">Waage leeren und TARE drücken.</span>
          </div>
          <div className="sd-calibrate-row">
            <label className="field sd-calibrate-field">
              <span className="field-label">Referenzgewicht (g)</span>
              <input
                className="input"
                type="number"
                min={1}
                step={1}
                value={refWeight}
                onChange={(e) => setRefWeight(e.target.value)}
                disabled={!w.has_scale}
              />
            </label>
            <Button variant="outline" icon={<CheckCircle2 size={16} />} onClick={calibrate} loading={busy === 'cal'} disabled={!w.has_scale}>
              Kalibrieren
            </Button>
          </div>
          <p className="field-hint">
            {!w.has_scale
              ? 'Die Waage wird in der Geräte-Konfiguration (ESPHome) eingerichtet.'
              : w.stable
                ? 'Referenzgewicht auflegen, warten bis der Wert stabil ist, dann Kalibrieren drücken.'
                : 'Warte, bis die Anzeige stabil ist, bevor du tarierst oder kalibrierst.'}
          </p>
        </Card>

        <Card
          eyebrow="NFC"
          title="Tag & aktuelle Spule"
          subtitle="Was gerade auf dem Leser liegt und mit welcher Spule es verknüpft ist."
          action={<Badge tone={s.nfc_state_present ? 'accent' : 'neutral'} dot>{s.nfc_state_present ? 'Tag erkannt' : 'Kein Tag'}</Badge>}
        >
          {twActive && (
            <Callout
              tone={tw.stage === 'failed' ? 'danger' : tw.stage === 'done' ? 'success' : 'info'}
              title={
                tw.stage === 'requesting'
                  ? 'Tag-Schreiben wird angefragt …'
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
                  <Button size="sm" variant="ghost" onClick={() => void k.act('/api/actions/tag-write-cancel', {}, 'Tag-Schreiben abgebrochen')}>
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
          )}

          {hasSpool ? (
            <>
              <div className="sd-spool-hero">
                <span className="sd-swatch sd-swatch-lg" style={{ background: cfColor || undefined }} />
                <div className="sd-spool-hero-copy">
                  <strong>{cf.material_type || 'Spule'}{cf.subtype ? ` ${cf.subtype}` : ''}</strong>
                  <span className="muted small">
                    #{cf.spool_id} · {[cf.brand, cf.color_name].filter(Boolean).join(' · ') || 'Keine Details'}
                  </span>
                </div>
                <div className="sd-spool-badges">
                  {s.tag_state !== 'none' && <Badge tone={s.tag_state === 'matches' ? 'accent' : 'warning'}>{TAG_STATE_LABEL[s.tag_state]}</Badge>}
                  {s.tag_writable && <Badge tone="accent">Tag beschreibbar</Badge>}
                </div>
              </div>
              <div className="meta-grid">
                <MetaRow label="Spulenname" value={cf.spool_name || '—'} />
                <MetaRow label="Restmenge" value={cf.label_weight_g > 0 ? `${formatGrams(remaining)} / ${formatGrams(cf.label_weight_g)}` : '—'} />
                <MetaRow label="Verbraucht" value={cf.label_weight_g > 0 ? formatGrams(cf.weight_used_g) : '—'} />
                <MetaRow label="Lagerort" value={cf.storage_location || '—'} />
                <MetaRow label="Tag-UID" value={s.last_tag_uid || cf.tray_uuid || '—'} mono />
                <MetaRow label="Tag-Format" value={cf.tag_format || '—'} />
              </div>
              {cf.label_weight_g > 0 && (
                <div className="sd-progress-block">
                  <ProgressBar
                    value={remaining}
                    max={cf.label_weight_g}
                    tone={remaining / cf.label_weight_g < 0.15 ? 'danger' : remaining / cf.label_weight_g < 0.3 ? 'warning' : 'accent'}
                  />
                </div>
              )}
              <div className="hero-actions">
                <Button icon={<Tag size={16} />} onClick={() => void k.act('/api/actions/tag-write', {}, 'Tag-Schreiben angefordert')}>
                  Tag schreiben
                </Button>
                <Button variant="outline" icon={<Link2 size={16} />} onClick={() => void k.act('/api/actions/tag-write', { spool_id: cf.spool_id }, 'Tag-Schreiben angefordert')}>
                  Auf diese Spule schreiben
                </Button>
                <Button variant="ghost" icon={<Unlink size={16} />} onClick={() => void k.act('/api/actions/unlink-tag', {}, 'Tag-Verknüpfung entfernt')}>
                  Tag trennen
                </Button>
                <Button variant="ghost" onClick={() => void k.act('/api/actions/dismiss-spool', {}, 'Spule geschlossen')}>
                  Schließen
                </Button>
              </div>
            </>
          ) : s.nfc_state_present ? (
            <>
              <div className="meta-grid">
                <MetaRow label="Tag-UID" value={s.last_tag_uid || '—'} mono />
                <MetaRow label="Tag-Status" value={tf.valid ? `${tf.format || 'Tag'} · ${tf.brand || 'Unbekannt'}` : 'Kein bekannter Filament-Payload'} />
              </div>
              {tf.valid ? (
                <>
                  <div className="sd-spool-hero">
                    <span className="sd-swatch sd-swatch-lg" style={{ background: tfColor || undefined }} />
                    <div className="sd-spool-hero-copy">
                      <strong>{tf.detailed_type || tf.material || 'Filament'}</strong>
                      <span className="muted small">{[tf.brand, tf.color_name].filter(Boolean).join(' · ') || tf.color_hex}</span>
                    </div>
                  </div>
                  <div className="meta-grid">
                    <MetaRow label="Material" value={tf.material || '—'} />
                    <MetaRow label="Füllgewicht" value={tf.spool_weight ? formatGrams(tf.spool_weight) : '—'} />
                    <MetaRow label="Leergewicht" value={tf.core_weight ? formatGrams(tf.core_weight) : '—'} />
                    <MetaRow label="Düse" value={tf.nozzle_temp_min || tf.nozzle_temp_max ? `${tf.nozzle_temp_min}–${tf.nozzle_temp_max} °C` : '—'} />
                  </div>
                </>
              ) : (
                <Callout tone="info" title="Tag ohne dekodierbare Filamentdaten">
                  Der Tag ist auf dem Leser, enthält aber keine bekannten Filamentdaten (z. B. leerer NTAG oder ein Tag, den Bambuddy selbst auswertet). Du kannst ihn trotzdem mit einer vorhandenen Spule verknüpfen.
                </Callout>
              )}
              <div className="hero-actions">
                {tf.valid && (
                  <Button icon={<Database size={16} />} onClick={() => void k.act('/api/actions/create-from-tag', {}, 'Neue Spule wird angelegt')}>
                    In Inventar anlegen
                  </Button>
                )}
                <select className="input sd-inline-select" value={linkSpoolId} onChange={(e) => setLinkSpoolId(e.target.value)}>
                  <option value="">Mit Spule verknüpfen …</option>
                  {inv.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      #{sp.id} · {sp.material} {sp.subtype} · {sp.color_name || sp.color_hex}
                    </option>
                  ))}
                </select>
                <Button variant="outline" icon={<Link2 size={16} />} onClick={linkTag} loading={busy === 'link'} disabled={!linkSpoolId}>
                  Verknüpfen
                </Button>
              </div>
            </>
          ) : (
            <div className="empty-panel">
              <Nfc size={26} />
              <strong>Kein NFC-Tag aufgelegt</strong>
              <span className="muted small">Lege eine Spule auf den Leser, um sie zu erkennen, zu verknüpfen oder zu beschreiben.</span>
            </div>
          )}
        </Card>
      </div>

      <Card
        eyebrow="DRUCKER & AMS"
        title={printer ? `${printer.name}${s.printer_connected ? '' : ' · offline'}` : 'Kein Drucker ausgewählt'}
        subtitle="Live-Telemetrie des ausgewählten Druckers und seiner AMS-/Ext-Fächer."
        action={
          <a className="inline-link" href="#/printer">
            AMS &amp; Drucker <ArrowRight size={14} />
          </a>
        }
      >
        {s.printer_connected ? (
          <>
            <div className="hero-progress-row">
              <ProgressBar value={s.printer.print_progress} tone={s.printer.print_state === 'PAUSE' ? 'warning' : s.printer.print_state === 'FAILED' ? 'danger' : 'accent'} />
              <span className="hero-progress-num">{Math.round(s.printer.print_progress)}%</span>
            </div>
            <div className="hero-meta-row">
              <span>{s.printer.print_job || stateLabelDe(s.printer.print_state)}</span>
              <span>
                {s.printer.total_layers > 0 ? `Schicht ${s.printer.layer_num} / ${s.printer.total_layers}` : 'Keine Schichtdaten'}
              </span>
              <span>{s.printer.remaining_time_min > 0 ? `Restzeit ${s.printer.remaining_time_min} Min` : '—'}</span>
            </div>
            <div className="meta-grid">
              <MetaRow label="Düse" value={`${formatTemp(s.printer.nozzle_temp)}${s.printer.nozzle_target > 0 ? ` → ${formatTemp(s.printer.nozzle_target)}` : ''}`} />
              <MetaRow label="Druckbett" value={`${formatTemp(s.printer.bed_temp)}${s.printer.bed_target > 0 ? ` → ${formatTemp(s.printer.bed_target)}` : ''}`} />
              <MetaRow label="Zustand" value={stateLabelDe(s.printer.print_state)} />
              <MetaRow label="Aktiver Tray" value={s.printer.tray_now === 254 ? 'Extern' : s.printer.tray_now === 255 ? 'Keiner' : s.printer.tray_now >= 0 ? `Tray ${s.printer.tray_now + 1}` : '—'} />
            </div>
            {s.ams_units.length > 0 && (
              <div className="sd-ams-mini-grid">
                {s.ams_units.map((u) => (
                  <div key={u.id} className="sd-ams-mini">
                    <div className="sd-ams-mini-head">
                      <strong>{u.display_name}</strong>
                      {u.drying && <Badge tone="accent">Trocknet</Badge>}
                      {u.is_ht && <Badge tone="neutral">HT</Badge>}
                      {u.is_vt && <Badge tone="neutral">Ext</Badge>}
                    </div>
                    <div className="sd-ams-mini-trays">
                      {u.trays.length === 0 && <span className="muted small">Keine Tray-Daten</span>}
                      {u.trays.map((t) => {
                        const c = normalizeHex(t.color_hex);
                        const active = t.spool_id > 0 && s.printer.tray_now === u.id * 4 + t.slot;
                        return (
                          <span
                            key={t.slot}
                            className={`sd-mini-tray ${active ? 'is-active' : ''} ${t.spool_id > 0 || t.present ? '' : 'is-empty'}`}
                            title={`Slot ${t.slot + 1}: ${t.material_type || 'leer'}`}
                            style={{ background: c || undefined }}
                          />
                        );
                      })}
                    </div>
                    <span className="muted small">
                      {u.trays.filter((t) => t.present || t.spool_id > 0 || Boolean(t.material_type)).length} /{' '}
                      {u.trays.length || 0} belegt · {u.trays.filter((t) => t.spool_id > 0).length} zugewiesen
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="empty-panel">
            <Printer size={26} />
            <strong>Keine Druckerdaten</strong>
            <span className="muted small">Sobald das SpoolBuddy mit Bambuddy und dem Drucker verbunden ist, erscheinen hier Temperaturen, Fortschritt und AMS-Fächer.</span>
          </div>
        )}
      </Card>

      {s.assign_warn && (
        <Callout tone="warning" title="Zuweisung mit Hinweis">
          {s.assign_warn}
        </Callout>
      )}
      {s.assign_note && (
        <Callout tone="info" title={s.assign_note_loading ? 'Zuweisung läuft …' : 'Zuweisung'}>
          {s.assign_note}
        </Callout>
      )}
      {s.assign_success && s.assign_slot_desc && (
        <Callout tone="success" title="Spule zugewiesen">
          {s.assign_slot_desc}
        </Callout>
      )}
      <div className="inline-flex gap-sm muted small">
        <Cloud size={14} /> Backend: {m.firmware} · Build {m.build} · MAC {m.mac}
      </div>
    </>
  );
}
