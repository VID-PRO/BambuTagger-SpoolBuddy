import { useState } from 'react';
import { Droplets, Link2, Plug, Printer, Thermometer, Unlink } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, Modal, ProgressBar, Toggle } from '../components/ui';
import { formatEta, formatGrams, formatTemp, normalizeHex, stateLabelDe } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';
import type { AmsTray } from '../lib/types';

interface AssignTarget {
  amsId: number;
  unitName: string;
  tray: AmsTray;
}

export function PrinterPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const inv = k.inventory?.inventory_spools ?? [];
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [assignSpoolId, setAssignSpoolId] = useState('');
  if (!s) return <PageLoading />;

  const printer = s.printers.find((p) => p.id === s.selected_printer_id) || s.printers[s.selected_printer_idx];
  const p = s.printer;
  const selectPrinter = async (id: string) => {
    if (!k.backend || id === s.selected_printer_id) return;
    try {
      await k.backend.action('/api/actions/select-printer', { printer_id: id });
      await k.refresh();
    } catch (e) {
      k.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const confirmAssign = async () => {
    if (!assignTarget) return;
    const id = Number(assignSpoolId);
    if (!Number.isFinite(id) || id <= 0) {
      k.toast('Bitte eine Spule auswählen.', 'error');
      return;
    }
    const ok = await k.act('/api/actions/assign-slot', {
      spool_id: id,
      ams_id: assignTarget.amsId,
      tray_slot: assignTarget.tray.slot,
    });
    if (ok) {
      setAssignTarget(null);
      setAssignSpoolId('');
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="DRUCKER · AMS & STECKDOSEN"
        title={
          <>
            Drucker <span className="accent">und AMS im Blick.</span>
          </>
        }
        lead="Live-Telemetrie des ausgewählten Druckers über Bambuddy, alle AMS-Fächer mit ihren zugewiesenen Spulen sowie die Steuerung der zugeordneten Smart Plugs."
      />

      <Card
        eyebrow="AUSGEWÄHLTER DRUCKER"
        title={printer ? printer.name : 'Kein Drucker ausgewählt'}
        action={s.printer_connected ? <Badge tone="accent" dot>Online</Badge> : <Badge tone="muted" dot>Offline</Badge>}
      >
        {s.printers.length > 0 ? (
          <div className="sd-printer-list">
            {s.printers.map((pr) => (
              <button
                type="button"
                key={pr.id}
                className={`sd-printer-chip ${pr.id === s.selected_printer_id ? 'is-active' : ''}`}
                onClick={() => void selectPrinter(pr.id)}
                title={[pr.model, pr.ip_address, pr.serial_number].filter(Boolean).join(' ? ') || pr.name}
              >
                <Printer size={13} /> {pr.name}
                <i className={`sd-chip-dot ${pr.online ? 'is-on' : ''}`} />
              </button>
            ))}
          </div>
        ) : (
          <Callout tone="warning" title="Keine Drucker in Bambuddy konfiguriert">
            Sobald du in Bambuddy einen Drucker anlegst, erscheint er hier automatisch. Die Verbindung zu Bambuddy konfigurierst du auf der Seite <strong>System</strong>.
          </Callout>
        )}
        {s.printer_connected ? (
          <>
            <div className="hero-progress-row">
              <ProgressBar value={p.print_progress} tone={p.print_state === 'PAUSE' ? 'warning' : p.print_state === 'FAILED' ? 'danger' : 'accent'} />
              <span className="hero-progress-num">{Math.round(p.print_progress)}%</span>
            </div>
            <div className="hero-meta-row">
              <span>{p.print_job || stateLabelDe(p.print_state)}</span>
              <span>{p.print_stage || stateLabelDe(p.print_state)}</span>
              <span>{p.total_layers > 0 ? `Schicht ${p.layer_num} / ${p.total_layers}` : 'Keine Schichtdaten'}</span>
              <span>{p.remaining_time_min > 0 ? `Restzeit ${formatEta(p.remaining_time_min)}` : '—'}</span>
            </div>
            <div className="meta-grid">
              <MetaRow label="Düsentemperatur" value={`${formatTemp(p.nozzle_temp)}${p.nozzle_target > 0 ? ` → ${formatTemp(p.nozzle_target)}` : ''}`} />
              <MetaRow label="Betttemperatur" value={`${formatTemp(p.bed_temp)}${p.bed_target > 0 ? ` → ${formatTemp(p.bed_target)}` : ''}`} />
              <MetaRow label="Druckzustand" value={stateLabelDe(p.print_state)} />
              <MetaRow label="Aktiver Tray" value={p.tray_now === 254 ? 'Externer Spulenhalter' : p.tray_now === 255 ? 'Kein Filament aktiv' : p.tray_now >= 0 ? `Tray ${p.tray_now + 1}` : '—'} />
              <MetaRow label="Dual-Extruder" value={p.dual_nozzle ? 'Ja' : 'Nein'} />
              <MetaRow label="Drucker-ID" value={s.selected_printer_id || '—'} mono />
            </div>
          </>
        ) : (
          <Callout tone="info" title="Keine Live-Daten vom Drucker">
            Sobald Bambuddy den ausgewählten Drucker erreicht, werden hier Temperaturen, Fortschritt und AMS-Daten angezeigt.
          </Callout>
        )}
      </Card>

      <Card
        eyebrow="AMS"
        title="AMS-Fächer & Spulenzuweisung"
        subtitle="Weise einem Slot eine Inventarspule zu oder entferne die Zuweisung. Die Auswahl des Druckers erfolgt auf dem Gerät bzw. in Bambuddy."
      >
        {s.ams_units.length === 0 ? (
          <div className="empty-panel">
            <Printer size={26} />
            <strong>Keine AMS-Einheiten gemeldet</strong>
            <span className="muted small">Sobald der Drucker AMS-Daten liefert, erscheinen die Fächer hier.</span>
          </div>
        ) : (
          <div className="sd-ams-list">
            {s.ams_units.map((u) => (
              <section key={u.id} className="sd-ams-unit">
                <header className="sd-ams-unit-head">
                  <div className="sd-ams-unit-title">
                    <span className="sd-ams-letter">{u.display_name.replace(/^AMS-?/, '') || u.id + 1}</span>
                    <div>
                      <strong>{u.display_name}</strong>
                      <span className="muted small">
                        {u.name || 'AMS'}
                        {u.custom_name ? ` · ${u.custom_name}` : ''}
                        {u.nozzle >= 0 ? ` · Düse ${u.nozzle === 1 ? 'L' : 'R'}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="sd-ams-unit-badges">
                    {u.is_ht && <Badge tone="neutral">AMS HT</Badge>}
                    {u.is_vt && <Badge tone="neutral">Extern</Badge>}
                    {u.drying && <Badge tone="accent" dot>Trocknet</Badge>}
                    {u.temp > 0 && (
                      <span className="sd-climate">
                        <Thermometer size={13} /> {formatTemp(u.temp)}
                      </span>
                    )}
                    {u.humidity > 0 && (
                      <span className="sd-climate">
                        <Droplets size={13} /> {u.humidity} %
                      </span>
                    )}
                  </div>
                </header>

                {u.trays.length === 0 ? (
                  <div className="muted small sd-ams-empty">Dieses Gerät meldet keine Tray-Daten.</div>
                ) : (
                  <div className="sd-tray-grid">
                    {u.trays.map((t) => {
                      const c = normalizeHex(t.color_hex);
                      const hasSpool = t.spool_id > 0;
                      const present = t.present || hasSpool || Boolean(t.material_type);
                      const pct = t.remain_pct >= 0 ? t.remain_pct : t.label_weight_g > 0 ? Math.round((t.remaining_g / t.label_weight_g) * 100) : -1;
                      const active = s.printer_connected && p.tray_now === u.id * 4 + t.slot;
                      return (
                        <div key={t.slot} className={`sd-tray ${present ? '' : 'is-empty'} ${active ? 'is-active' : ''}`}>
                          <div className="sd-tray-head">
                            <span className="sd-tray-slot">Slot {t.slot + 1}</span>
                            {active && <Badge tone="accent">Aktiv</Badge>}
                            {hasSpool ? <Badge tone="accent">#{t.spool_id}</Badge> : <Badge tone="muted">Frei</Badge>}
                            <span className="sd-tray-swatch" style={{ background: present && c ? c : undefined }} />
                          </div>
                          {present ? (
                            <>
                              <strong className="sd-tray-material">{t.material_type || 'Unbekannt'}</strong>
                              <span className="muted small sd-tray-detail">
                                {[t.brand, t.subtype, t.color_name].filter(Boolean).join(' · ') || 'Keine Spulendetails'}
                              </span>
                              <div className="sd-tray-weight">
                                <span>
                                  {t.label_weight_g > 0 ? `${formatGrams(t.remaining_g)} / ${formatGrams(t.label_weight_g)}` : 'Gewicht unbekannt'}
                                </span>
                                {pct >= 0 && <strong>{pct} %</strong>}
                              </div>
                              {pct >= 0 && <ProgressBar value={Math.max(0, pct)} tone={pct <= 15 ? 'danger' : pct <= 30 ? 'warning' : 'accent'} />}
                              <div className="sd-tray-actions">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  icon={<Link2 size={13} />}
                                  onClick={() => {
                                    setAssignTarget({ amsId: u.id, unitName: u.display_name, tray: t });
                                    setAssignSpoolId(hasSpool ? String(t.spool_id) : '');
                                  }}
                                >
                                  {hasSpool ? 'Ändern' : 'Zuweisen'}
                                </Button>
                                {hasSpool && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    icon={<Unlink size={13} />}
                                    onClick={() => void k.act('/api/actions/clear-slot', { ams_id: u.id, tray_slot: t.slot }, 'Slot-Zuweisung entfernt')}
                                  >
                                    Entfernen
                                  </Button>
                                )}
                              </div>
                            </>
                          ) : (
                            <div className="sd-tray-empty">
                              <span className="muted small">Kein Filament erkannt</span>
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Link2 size={13} />}
                                onClick={() => {
                                  setAssignTarget({ amsId: u.id, unitName: u.display_name, tray: t });
                                  setAssignSpoolId('');
                                }}
                              >
                                Zuweisen
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </Card>

      <Card
        eyebrow="SMART PLUGS"
        title="Steckdosen"
        subtitle="Dem ausgewählten Drucker zugeordnete Steckdosen direkt ein- und ausschalten."
      >
        {s.plugs.length === 0 ? (
          <div className="empty-panel">
            <Plug size={26} />
            <strong>Keine Steckdosen zugeordnet</strong>
            <span className="muted small">Weise in Bambuddy eine Smart Plug dem Drucker zu, um sie hier zu steuern.</span>
          </div>
        ) : (
          <div className="stack-col">
            {s.plugs.map((p) => (
              <Toggle
                key={p.id}
                label={
                  <span className="inline-flex gap-sm">
                    <Plug size={15} /> {p.name}
                    {p.id === s.power_plug_id && <Badge tone="accent">Druckerstrom</Badge>}
                  </span>
                }
                hint={p.on ? 'Eingeschaltet' : 'Ausgeschaltet'}
                checked={p.on}
                onChange={() => void k.act('/api/actions/toggle-plug', { plug_id: p.id }, p.on ? `${p.name} wird ausgeschaltet` : `${p.name} wird eingeschaltet`)}
              />
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(assignTarget)}
        title={assignTarget ? `${assignTarget.unitName} · Slot ${assignTarget.tray.slot + 1} belegen` : 'Slot belegen'}
        onClose={() => {
          setAssignTarget(null);
          setAssignSpoolId('');
        }}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setAssignTarget(null);
                setAssignSpoolId('');
              }}
            >
              Abbrechen
            </Button>
            <Button icon={<Link2 size={16} />} onClick={() => void confirmAssign()} disabled={!assignSpoolId}>
              Zuweisen
            </Button>
          </>
        }
      >
        <p className="card-text">
          Wähle eine Spule aus dem Inventar. Das SpoolBuddy teilt die Zuweisung an Bambuddy mit; der Drucker übernimmt sie anschließend.
        </p>
        {assignTarget && (
          <div className="meta-grid sd-assign-current">
            <MetaRow label="AMS-Einheit" value={assignTarget.unitName} />
            <MetaRow label="Slot" value={String(assignTarget.tray.slot + 1)} />
            <MetaRow label="Aktuell" value={assignTarget.tray.material_type ? `${assignTarget.tray.material_type}${assignTarget.tray.color_name ? ` · ${assignTarget.tray.color_name}` : ''}` : 'Leer'} />
          </div>
        )}
        <label className="field">
          <span className="field-label">Inventarspule</span>
          <select className="input" value={assignSpoolId} onChange={(e) => setAssignSpoolId(e.target.value)}>
            <option value="">Bitte auswählen …</option>
            {inv.map((sp) => (
              <option key={sp.id} value={sp.id}>
                #{sp.id} · {sp.material} {sp.subtype} · {sp.color_name || sp.color_hex} · {formatGrams(sp.remaining_g)} rest
              </option>
            ))}
          </select>
          <span className="field-hint">Nur aktive Spulen aus dem Inventar werden angeboten.</span>
        </label>
      </Modal>
    </>
  );
}
