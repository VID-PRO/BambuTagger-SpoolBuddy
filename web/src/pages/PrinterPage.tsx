import { useEffect, useRef, useState } from 'react';
import { Droplets, KeyRound, Link2, Plug, Plus, Printer, RefreshCw, Search, Thermometer, Trash2, Unlink } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, MetaRow, Modal, ProgressBar, TextField, Toggle } from '../components/ui';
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
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', ip_address: '', serial_number: '', access_code: '', model: '' });
  const [addSearch, setAddSearch] = useState('');
  const [addPending, setAddPending] = useState(false);
  const [addError, setAddError] = useState('');
  const [showDelete, setShowDelete] = useState(false);
  const [deleteArchives, setDeleteArchives] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [adminUser, setAdminUser] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [adminPending, setAdminPending] = useState(false);
  const manageGenRef = useRef<number | null>(null);
  const adminGenRef = useRef<number | null>(null);

  useEffect(() => {
    if (!s) return;
    const gen = s.printer_manage_generation;
    if (manageGenRef.current === null) {
      manageGenRef.current = gen;
      return;
    }
    if (gen === manageGenRef.current) return;
    manageGenRef.current = gen;
    const msg = s.printer_manage_message || 'Drucker aktualisiert';
    if (addPending) {
      setAddPending(false);
      if (s.printer_manage_ok) {
        setShowAdd(false);
        setAddError('');
        k.toast(msg, 'ok');
      } else {
        setAddError(msg);
      }
    }
    if (deletePending) {
      setDeletePending(false);
      if (s.printer_manage_ok) {
        setShowDelete(false);
        k.toast(msg, 'ok');
      } else {
        k.toast(msg, 'error');
      }
    }
  }, [s?.printer_manage_generation]);

  useEffect(() => {
    if (!s) return;
    const gen = s.printer_admin_generation;
    if (adminGenRef.current === null) {
      adminGenRef.current = gen;
      return;
    }
    if (gen === adminGenRef.current) return;
    adminGenRef.current = gen;
    if (!adminPending) return;
    setAdminPending(false);
    if (s.printer_admin_authenticated && !s.printer_admin_required) {
      setAdminPass('');
      k.toast(s.printer_admin_message || 'Admin bei Bambuddy angemeldet', 'ok');
      if (showAdd) void k.act('/api/actions/discover-printers', {}, 'Netzwerksuche gestartet');
    } else {
      k.toast(s.printer_admin_message || 'Anmeldung fehlgeschlagen', 'error');
    }
  }, [s?.printer_admin_generation]);

  if (!s) return <PageLoading />;

  const printer = s.printers.find((p) => p.id === s.selected_printer_id) || s.printers[s.selected_printer_idx];
  const p = s.printer;
  const discovery = s.printer_discovery;
  const discovered = discovery?.printers ?? [];
  const addQuery = addSearch.trim().toLowerCase();
  const filteredDiscovered = addQuery
    ? discovered.filter((d) =>
        [d.name, d.serial, d.ip_address, d.model].some((v) => (v || '').toLowerCase().includes(addQuery)),
      )
    : discovered;

  const selectPrinter = async (id: string) => {
    if (!k.backend || id === s.selected_printer_id) return;
    try {
      await k.backend.action('/api/actions/select-printer', { printer_id: id });
      await k.refresh();
    } catch (e) {
      k.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const openAddPrinter = () => {
    setAddForm({ name: '', ip_address: '', serial_number: '', access_code: '', model: '' });
    setAddSearch('');
    setAddError('');
    setAddPending(false);
    setShowAdd(true);
    void k.act('/api/actions/discover-printers', {}, 'Netzwerksuche gestartet');
  };

  const submitAdminLogin = async () => {
    const username = adminUser.trim();
    if (!username || !adminPass) {
      k.toast('Bitte Bambuddy-Benutzername und Passwort angeben.', 'error');
      return;
    }
    setAdminPending(true);
    const ok = await k.act(
      '/api/actions/bambuddy-login',
      { username, password: adminPass },
      'Anmeldung läuft …',
    );
    if (!ok) setAdminPending(false);
  };

  const adminLoginForm = (
    <div className="sd-admin-login">
      <div className="sd-form-grid">
        <TextField
          label="Bambuddy-Benutzername"
          value={adminUser}
          autoComplete="username"
          onChange={(e) => setAdminUser(e.target.value)}
          placeholder="admin"
        />
        <TextField
          label="Passwort"
          type="password"
          autoComplete="current-password"
          value={adminPass}
          onChange={(e) => setAdminPass(e.target.value)}
          placeholder="Bambuddy-Admin-Passwort"
        />
      </div>
      {s.printer_admin_message && <p className="muted small">{s.printer_admin_message}</p>}
      <div className="sd-printer-actions">
        <Button
          size="sm"
          icon={<KeyRound size={14} />}
          loading={adminPending}
          disabled={!adminUser.trim() || !adminPass}
          onClick={() => void submitAdminLogin()}
        >
          Admin anmelden
        </Button>
      </div>
    </div>
  );

  const chooseDiscovered = (d: typeof discovered[number]) => {
    setAddForm((prev) => ({
      ...prev,
      name: d.name || d.model || d.serial || d.ip_address || prev.name,
      ip_address: d.ip_address || prev.ip_address,
      serial_number: d.serial || prev.serial_number,
      model: d.model || prev.model,
    }));
    setAddError('');
  };

  const submitAddPrinter = async () => {
    const ip = addForm.ip_address.trim();
    const serial = addForm.serial_number.trim().toUpperCase();
    const code = addForm.access_code.trim();
    const model = addForm.model.trim();
    const name = addForm.name.trim() || model || `Printer ${serial}`;
    if (!ip || !serial || !code) {
      setAddError('Bitte IP-Adresse, Seriennummer und Zugangscode angeben.');
      return;
    }
    setAddError('');
    setAddPending(true);
    const ok = await k.act(
      '/api/actions/add-printer',
      {
        name,
        ip_address: ip,
        serial_number: serial,
        access_code: code,
        model,
      },
      'Drucker wird angelegt \u2026',
    );
    if (!ok) {
      setAddPending(false);
      setAddError('Drucker konnte nicht angelegt werden.');
    }
  };

  const submitDeletePrinter = async () => {
    if (!printer) return;
    setDeletePending(true);
    const ok = await k.act(
      '/api/actions/delete-printer',
      {
        printer_id: printer.id,
        delete_archives: deleteArchives,
      },
      'Drucker wird gel\u00f6scht \u2026',
    );
    if (!ok) setDeletePending(false);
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
        lead="Live-Telemetrie des ausgewählten Druckers, alle AMS-Fächer mit ihren zugewiesenen Spulen sowie die Steuerung der zugeordneten Smart Plugs."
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
          <Callout tone="warning" title="Keine Drucker konfiguriert">
            Lege einen Drucker über die Netzwerksuche an oder füge ihn mit IP-Adresse, Seriennummer und Zugangscode hinzu.
          </Callout>
        )}
        <div className="sd-printer-actions">
          <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={openAddPrinter}>
            Drucker hinzufügen
          </Button>
          <Button
            size="sm"
            variant="danger-ghost"
            icon={<Trash2 size={14} />}
            disabled={!printer}
            onClick={() => {
              setDeleteArchives(false);
              setDeletePending(false);
              setShowDelete(true);
            }}
          >
            Drucker löschen
          </Button>
        </div>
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

      {s.printer_admin_required && (
        <Card eyebrow="BAMBUDDY-ZUGANG" title="Admin-Anmeldung für die Druckerverwaltung">
          <Callout tone="warning" title="Bambuddy erlaubt API-Keys keine Druckerverwaltung">
            Suche, Anlegen und Löschen von Druckern sind in Bambuddy Admin-Aktionen. Melde dich einmal mit
            einem Bambuddy-Admin-Konto an. Die Zugangsdaten werden auf dem SpoolBuddy gespeichert und auch für
            die Druckerverwaltung auf dem Display verwendet.
          </Callout>
          {adminLoginForm}
        </Card>
      )}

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
        open={showAdd}
        title="Drucker hinzufügen"
        onClose={() => {
          if (!addPending) setShowAdd(false);
        }}
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowAdd(false)} disabled={addPending}>
              Abbrechen
            </Button>
            <Button
              icon={<Plus size={16} />}
              loading={addPending}
              disabled={!addForm.ip_address.trim() || !addForm.serial_number.trim() || !addForm.access_code.trim()}
              onClick={() => void submitAddPrinter()}
            >
              Hinzufügen
            </Button>
          </>
        }
      >
        {s.printer_admin_required && (
          <Callout tone="warning" title="Bambuddy-Admin-Anmeldung erforderlich">
            {adminLoginForm}
          </Callout>
        )}
        <Callout
          tone={discovery?.done && discovered.length === 0 ? 'warning' : 'info'}
          title="Drucker im Netzwerk suchen"
        >
          <div className="sd-discovery-bar">
            <Button
              size="sm"
              variant="outline"
              icon={<RefreshCw size={14} />}
              loading={Boolean(discovery?.running)}
              disabled={Boolean(discovery?.running)}
              onClick={() => void k.act('/api/actions/discover-printers', {}, 'Netzwerksuche gestartet')}
            >
              Netzwerk durchsuchen
            </Button>
            <span className="muted small">
              {discovery?.running
                ? discovery.message || 'Suche läuft…'
                : discovery?.message || 'Noch nicht gesucht'}
            </span>
          </div>
          {discovered.length > 0 && (
            <>
              <div className="sd-search sd-discovery-search">
                <Search size={14} />
                <input
                  className="input"
                  value={addSearch}
                  onChange={(e) => setAddSearch(e.target.value)}
                  placeholder="Gefundene Drucker durchsuchen (Name, IP, Seriennummer)?"
                  aria-label="Gefundene Drucker durchsuchen"
                />
              </div>
              <div className="sd-discovered-list">
                {filteredDiscovered.map((d, idx) => (
                  <button
                    type="button"
                    key={`${d.serial || d.ip_address}-${idx}`}
                    className="sd-discovered-item"
                    onClick={() => chooseDiscovered(d)}
                  >
                    <strong>{d.name || d.model || d.serial || d.ip_address}</strong>
                    <span className="muted small">
                      {[d.model || 'Drucker', d.ip_address, d.serial || 'Seriennummer manuell eingeben']
                        .filter(Boolean)
                        .join(' ? ')}
                    </span>
                  </button>
                ))}
                {filteredDiscovered.length === 0 && (
                  <span className="muted small">Kein Treffer für „{addSearch}“.</span>
                )}
              </div>
            </>
          )}
        </Callout>

        <p className="card-text">
          Gefundenen Drucker anklicken oder die Felder manuell ausfüllen. Bambuddy prüft die Verbindung und legt den
          Drucker anschließend an.
        </p>
        <div className="sd-form-grid">
          <TextField
            label="Name"
            value={addForm.name}
            onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="z. B. X1C Werkstatt"
          />
          <TextField
            label="IP-Adresse"
            value={addForm.ip_address}
            onChange={(e) => setAddForm((f) => ({ ...f, ip_address: e.target.value }))}
            placeholder="192.168.1.50"
            required
          />
          <TextField
            label="Seriennummer"
            value={addForm.serial_number}
            onChange={(e) => setAddForm((f) => ({ ...f, serial_number: e.target.value.toUpperCase() }))}
            placeholder="00M09A000000001"
            required
          />
          <TextField
            label="Zugangscode"
            type="password"
            autoComplete="new-password"
            value={addForm.access_code}
            onChange={(e) => setAddForm((f) => ({ ...f, access_code: e.target.value }))}
            placeholder="LAN-Zugangscode"
            hint="Access Code aus den LAN-Einstellungen des Druckers"
            required
          />
          <TextField
            label="Modell (optional)"
            value={addForm.model}
            onChange={(e) => setAddForm((f) => ({ ...f, model: e.target.value }))}
            placeholder="X1 Carbon, P1S, A1 mini ?"
          />
        </div>
        {addError && (
          <Callout tone="danger" title="Hinzufügen fehlgeschlagen">
            {addError}
          </Callout>
        )}
      </Modal>

      <Modal
        open={showDelete}
        title="Drucker löschen"
        onClose={() => {
          if (!deletePending) setShowDelete(false);
        }}
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowDelete(false)} disabled={deletePending}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 size={16} />}
              loading={deletePending}
              onClick={() => void submitDeletePrinter()}
            >
              Löschen
            </Button>
          </>
        }
      >
        {s.printer_admin_required && (
          <Callout tone="warning" title="Bambuddy-Admin-Anmeldung erforderlich">
            {adminLoginForm}
          </Callout>
        )}
        <p className="card-text">
          Soll der Drucker <strong>{printer?.name || s.selected_printer_id}</strong> wirklich aus Bambuddy gelöscht
          werden?
        </p>
        <Toggle
          label="Druckarchive dieses Druckers ebenfalls löschen"
          hint="Ohne Häkchen bleiben die Archive erhalten und verlieren nur die Druckerzuordnung."
          checked={deleteArchives}
          onChange={setDeleteArchives}
        />
        <Callout tone="warning" title="Drucker wird entfernt">
          Der Drucker verschwindet anschließend aus SpoolBuddy und Bambuddy. Smart-Plug-Zuordnungen und AMS-Fächer
          werden vom Backend bereinigt.
        </Callout>
      </Modal>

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
