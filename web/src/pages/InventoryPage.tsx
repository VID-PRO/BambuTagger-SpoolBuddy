import { useEffect, useRef, useState } from 'react';
import { Archive, Database, Link2, Nfc, Plus, Printer, RefreshCw, Scale, Search, Tag, Unlink } from 'lucide-react';
import { PageHeader, PageLoading } from '../components/PageHeader';
import { Badge, Button, Callout, Card, Modal, ProgressBar, TextField } from '../components/ui';
import { formatGrams, normalizeHex } from '../lib/format';
import { useSpoolBuddy } from '../lib/store';
import type { InventorySpool } from '../lib/types';

interface NewSpoolForm {
  material: string;
  subtype: string;
  brand: string;
  color_name: string;
  color_hex: string;
  label_weight: string;
}

const EMPTY_FORM: NewSpoolForm = {
  material: 'PLA',
  subtype: '',
  brand: '',
  color_name: '',
  color_hex: '#22C55E',
  label_weight: '1000',
};

function filterSpools(spools: InventorySpool[], search: string): InventorySpool[] {
  const q = search.trim().toLowerCase();
  if (!q) return spools;
  return spools.filter((sp) =>
    [String(sp.id), sp.material, sp.subtype, sp.brand, sp.color_name, sp.location, sp.tag_uid, sp.slicer_filament]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
}

export function InventoryPage() {
  const k = useSpoolBuddy();
  const s = k.status;
  const inv = k.inventory;
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<NewSpoolForm>(EMPTY_FORM);
  const [formTouched, setFormTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<InventorySpool | null>(null);

  useEffect(() => {
    if (inv && inv.created_spool_id > 0 && createOpen) {
      // a create action finished; close the modal once the refreshed inventory arrives
      setCreateOpen(false);
    }
  }, [inv?.created_spool_id, inv?.inventory_spools_generation, createOpen]);

  // Forward the current inventory search matches to Bambuddy's location-based
  // WLED spool search (debounced) so the configured storage locations light
  // up. Only a non-empty search text triggers it; while the search stays open
  // the highlight is refreshed every 60 s (Bambuddy expires it after 2 min).
  // Clearing the search or leaving the page releases the highlight.
  const highlightWledSpools = k.highlightWledSpools;
  const searchActive = search.trim().length > 0;
  const wledSpools =
    searchActive && inv
      ? filterSpools(inv.inventory_spools, search).map((sp) => {
          const hex = (sp.color_hex || '').replace(/^#/, '');
          const rgba = sp.rgba || (hex.length >= 6 ? `${hex.slice(0, 6)}FF` : '');
          return { id: sp.id, location_id: sp.location_id > 0 ? sp.location_id : null, rgba };
        })
      : [];
  const wledKey = JSON.stringify(wledSpools);
  const wledSentRef = useRef(false);
  useEffect(() => {
    if (wledSpools.length === 0) {
      // A page that never sent a highlight must not clear another tab's one.
      if (!wledSentRef.current) return;
      const timer = window.setTimeout(() => {
        wledSentRef.current = false;
        void highlightWledSpools([]);
      }, 180);
      return () => window.clearTimeout(timer);
    }
    const send = () => {
      wledSentRef.current = true;
      void highlightWledSpools(JSON.parse(wledKey) as { id: number; location_id: number | null; rgba: string }[]);
    };
    const timer = window.setTimeout(send, 180);
    const refresh = window.setInterval(() => {
      void highlightWledSpools(JSON.parse(wledKey) as { id: number; location_id: number | null; rgba: string }[]);
    }, 60_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(refresh);
    };
  }, [wledKey, wledSpools.length, highlightWledSpools]);
  useEffect(() => {
    return () => {
      if (!wledSentRef.current) return;
      wledSentRef.current = false;
      void highlightWledSpools([]);
    };
  }, [highlightWledSpools]);

  if (!s || !inv) return <PageLoading />;

  const spools = inv.inventory_spools;
  const filtered = filterSpools(spools, search);
  const scaleReady = s.weight.has_scale && s.weight.ok && s.weight.grams > 0;
  const linkedLocations = s.storage_locations.filter((l) => l.identifier).length;
  const taggedCount = spools.filter((sp) => sp.tagged).length;

  const hex = normalizeHex(form.color_hex);
  const weightNum = Number(form.label_weight);
  const formError = formTouched && !form.material.trim()
    ? 'Bitte ein Material angeben (z. B. PLA).'
    : formTouched && (!Number.isFinite(weightNum) || weightNum <= 0)
      ? 'Bitte ein Füllgewicht größer 0 g angeben.'
      : undefined;

  const submitCreate = async () => {
    setFormTouched(true);
    if (!form.material.trim() || !Number.isFinite(weightNum) || weightNum <= 0) return;
    setSaving(true);
    try {
      const ok = await k.act('/api/actions/create-spool', {
        material: form.material.trim(),
        subtype: form.subtype.trim(),
        brand: form.brand.trim(),
        color_name: form.color_name.trim(),
        color_hex: (hex ? hex.slice(1) : form.color_hex.trim().replace(/^#/, '')) || '888888',
        label_weight: weightNum,
      });
      if (ok) {
        setForm(EMPTY_FORM);
        setFormTouched(false);
        setCreateOpen(false);
        await k.refreshInventory();
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    const ok = await k.act('/api/actions/archive-spool', { spool_id: archiveTarget.id }, `Spule #${archiveTarget.id} archiviert`);
    if (ok) {
      setArchiveTarget(null);
      await k.refreshInventory();
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="INVENTAR · SPULEN & LAGERORTE"
        title={
          <>
            Dein Filament. <span className="accent">Sauber verwaltet.</span>
          </>
        }
        lead="Alle aktiven Spulen aus Bambuddy mit Restmenge, Lagerort und Tag-Status. Lege neue Spulen an, beschreibe NFC-Tags, buche Gewichte und verwalte Lagerorte."
        action={
          <div className="inline-flex gap-sm">
            <Button variant="outline" icon={<RefreshCw size={15} />} onClick={() => void k.act('/api/actions/refresh', {}, 'Aktualisierung angefordert')}>
              Aktualisieren
            </Button>
            <Button icon={<Plus size={16} />} onClick={() => setCreateOpen(true)}>
              Neue Spule
            </Button>
          </div>
        }
      />

      <div className="stat-grid">
        <div className="stat-tile">
          <div className="stat-label">Aktive Spulen</div>
          <div className="stat-value">{spools.length}</div>
          <div className="stat-sub">{filtered.length !== spools.length ? `${filtered.length} gefiltert` : 'Im Inventar'}</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Mit NFC-Tag</div>
          <div className="stat-value tone-text-accent">{taggedCount}</div>
          <div className="stat-sub">Von {spools.length} Spulen</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Lagerorte</div>
          <div className="stat-value">{s.storage_locations.length}</div>
          <div className="stat-sub">{linkedLocations} mit Tag verknüpft</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Waagenmessung</div>
          <div className="stat-value">{scaleReady ? formatGrams(s.weight.grams) : '—'}</div>
          <div className="stat-sub">{scaleReady ? (s.weight.stable ? 'Stabil – buchbar' : 'Wackelt noch') : s.weight.has_scale ? 'Waage offline' : 'Keine Waage'}</div>
        </div>
      </div>

      {inv.created_spool_id > 0 && (
        <Callout tone="success" title={`Spule #${inv.created_spool_id} angelegt`}>
          Die neue Spule ist im Inventar verfügbar und kann jetzt einem AMS-Slot zugewiesen oder mit einem Tag versehen werden.
        </Callout>
      )}

      <Card
        eyebrow="SPULEN"
        title="Inventar"
        subtitle="Daten kommen aus Bambuddy; Aktionen werden über das SpoolBuddy ausgeführt."
        action={
          <div className="sd-search">
            <Search size={14} />
            <input
              className="input"
              placeholder="Suchen: Material, Marke, Farbe, Lagerort, ID …"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              spellCheck={false}
            />
          </div>
        }
      >
        {inv.inventory_spools_loading && spools.length === 0 ? (
          <div className="empty-panel">
            <Database size={26} />
            <strong>Inventar wird geladen …</strong>
            <span className="muted small">Warte auf die Antwort von Bambuddy.</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-panel">
            <Database size={26} />
            <strong>{spools.length === 0 ? 'Keine aktiven Spulen gefunden' : 'Keine Treffer'}</strong>
            <span className="muted small">
              {spools.length === 0 ? 'Lege über „Neue Spule“ eine Spule an oder prüfe die Verbindung zu Bambuddy.' : 'Passe die Suche an oder leere das Suchfeld.'}
            </span>
          </div>
        ) : (
          <div className="sd-inventory-list">
            {filtered.map((sp) => {
              const color = normalizeHex(sp.color_hex);
              const pct = sp.net_weight_g > 0 ? Math.max(0, Math.min(100, Math.round((sp.remaining_g / sp.net_weight_g) * 100))) : null;
              const isCurrent = s.spool_selected && s.current_filament.spool_id === sp.id;
              return (
                <article key={sp.id} className={`sd-inv-card ${isCurrent ? 'is-current' : ''}`}>
                  <div className="sd-inv-main">
                    <span className="sd-swatch" style={{ background: color || undefined }} />
                    <div className="sd-inv-copy">
                      <div className="sd-inv-title">
                        <strong>
                          {sp.material}{sp.subtype ? ` ${sp.subtype}` : ''}
                          {sp.brand ? ` · ${sp.brand}` : ''}
                        </strong>
                        <span className="muted small">#{sp.id}</span>
                        {isCurrent && <Badge tone="accent">Auf Leser</Badge>}
                        {sp.tagged ? <Badge tone="accent" dot>Tag</Badge> : <Badge tone="muted" dot>Ohne Tag</Badge>}
                        {sp.slicer_filament && <Badge tone="neutral">{sp.slicer_filament}</Badge>}
                      </div>
                      <div className="sd-inv-meta muted small">
                        <span>Farbe: <strong>{sp.color_name || sp.color_hex || '—'}</strong></span>
                        <span>Lagerort: <strong>{sp.location || '—'}</strong></span>
                        <span>Temperatur: <strong>{sp.nozzle_temp_min || sp.nozzle_temp_max ? `${sp.nozzle_temp_min}–${sp.nozzle_temp_max} °C` : '—'}</strong></span>
                        {sp.tag_uid && <span>Tag-UID: <strong className="mono">{sp.tag_uid}</strong></span>}
                      </div>
                      <div className="sd-inv-weight-row">
                        <div className="sd-inv-weight-copy">
                          <span>
                            Rest: <strong>{formatGrams(sp.remaining_g)}</strong> / {formatGrams(sp.net_weight_g)}
                            {pct !== null ? ` · ${pct} %` : ''}
                          </span>
                          <span className="muted small">
                            Verbraucht {formatGrams(sp.weight_used_g)}
                            {sp.core_weight_g > 0 ? ` · Leergewicht ${formatGrams(sp.core_weight_g)}` : ''}
                            {sp.last_scale_weight_g > 0 ? ` · letzte Wägung ${formatGrams(sp.last_scale_weight_g)}` : ''}
                          </span>
                        </div>
                        {pct !== null && (
                          <div className="sd-inv-bar">
                            <ProgressBar value={pct} tone={pct <= 15 ? 'danger' : pct <= 30 ? 'warning' : 'accent'} />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="sd-inv-actions">
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<Tag size={13} />}
                      onClick={() => void k.act('/api/actions/tag-write', { spool_id: sp.id }, `Tag-Schreiben für Spule #${sp.id} angefordert`)}
                    >
                      Tag schreiben
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<Scale size={13} />}
                      disabled={!scaleReady}
                      onClick={() => void k.act('/api/actions/record-weight', { spool_id: sp.id }, `Gewicht ${formatGrams(s.weight.grams)} für Spule #${sp.id} gebucht`)}
                    >
                      Wiegen ({scaleReady ? formatGrams(s.weight.grams) : '—'})
                    </Button>
                    {s.label_printer?.present && (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Printer size={13} />}
                        disabled={Boolean(s.label_printer.busy)}
                        onClick={() => void k.act('/api/actions/print-label', { spool_id: sp.id }, `Etikettendruck für Spule #${sp.id} gestartet`)}
                      >
                        Etikett drucken
                      </Button>
                    )}
                    {sp.tagged && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Unlink size={13} />}
                        onClick={() => void k.act('/api/actions/untag-spool', { spool_id: sp.id }, `Tag-Verknüpfung von Spule #${sp.id} entfernt`)}
                      >
                        Tag entfernen
                      </Button>
                    )}
                    <Button size="sm" variant="danger-ghost" icon={<Archive size={13} />} onClick={() => setArchiveTarget(sp)}>
                      Archivieren
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {inv.recent_spools.length > 0 && (
          <div className="sd-recent-row">
            <span className="muted small">Zuletzt angelegt:</span>
            {inv.recent_spools.map((r) => (
              <span key={r.id} className="sd-recent-chip">
                <i style={{ background: normalizeHex(r.color_hex) || '#333' }} />
                #{r.id} {r.material}{r.brand ? ` · ${r.brand}` : ''}
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card
        eyebrow="LAGERORTE"
        title="Lagerorte & NFC-Tags"
        subtitle="Verknüpfe einen NFC-Tag mit einem Lagerort: Der nächste Scan auf dem Leser wird diesem Ort zugeordnet."
        action={
          <Button variant="outline" size="sm" icon={<RefreshCw size={14} />} onClick={() => void k.act('/api/actions/refresh', {}, 'Lagerorte werden aktualisiert')}>
            Neu laden
          </Button>
        }
      >
        {s.location_link_conflict_msg && (
          <Callout tone="warning" title="Tag bereits verknüpft">
            {s.location_link_conflict_msg}
          </Callout>
        )}
        {s.location_link_pending_id > 0 && (
          <Callout tone="info" title="Verknüpfungsmodus aktiv">
            Lege jetzt einen NFC-Tag auf den Leser, um ihn mit{' '}
            <strong>{(s.storage_locations.find((l) => l.id === s.location_link_pending_id)?.path || s.storage_locations.find((l) => l.id === s.location_link_pending_id)?.name) || `Lagerort #${s.location_link_pending_id}`}</strong> zu verknüpfen.{' '}
            <span className="sd-inline-actions">
              <Button size="sm" variant="ghost" onClick={() => void k.act('/api/actions/cancel-link-location', {}, 'Verknüpfen abgebrochen')}>
                Abbrechen
              </Button>
            </span>
          </Callout>
        )}
        {s.storage_locations.length === 0 ? (
          <div className="empty-panel">
            <Link2 size={26} />
            <strong>Keine Lagerorte vorhanden</strong>
            <span className="muted small">Lege Lagerorte in Bambuddy an, um Spulen und NFC-Tags zu organisieren.</span>
          </div>
        ) : (
          <div className="sd-location-list">
            {s.storage_locations.map((loc) => {
              const pending = s.location_link_pending_id === loc.id;
              const locLabel = loc.path || loc.name;
              return (
                <div key={loc.id} className={`sd-location-row ${pending ? 'is-pending' : ''}`}>
                  <div className="sd-location-copy">
                    <strong>{locLabel}</strong>
                    <span className="muted small">
                      {loc.spool_count} Spule{loc.spool_count === 1 ? '' : 'n'}
                      {loc.identifier ? <> · Tag <code className="mono">{loc.identifier}</code></> : ' · Kein Tag'}
                    </span>
                  </div>
                  <div className="sd-location-actions">
                    {loc.identifier ? (
                      <Badge tone="accent" dot>Tag verknüpft</Badge>
                    ) : (
                      <Badge tone="muted" dot>Ohne Tag</Badge>
                    )}
                    {pending ? (
                      <Button size="sm" variant="ghost" icon={<Nfc size={13} />} onClick={() => void k.act('/api/actions/cancel-link-location', {}, 'Verknüpfen abgebrochen')}>
                        Warte auf Tag … (Abbrechen)
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Link2 size={13} />}
                        disabled={s.location_link_pending_id > 0}
                        onClick={() => void k.act('/api/actions/begin-link-location', { location_id: loc.id }, `Bitte NFC-Tag für ${locLabel} auflegen`)}
                      >
                        Tag verknüpfen
                      </Button>
                    )}
                    {loc.identifier && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Unlink size={13} />}
                        onClick={() => void k.act('/api/actions/unlink-location', { location_id: loc.id }, `Tag von ${locLabel} gelöst`)}
                      >
                        Tag lösen
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={createOpen}
        title="Neue Spule anlegen"
        onClose={() => {
          setCreateOpen(false);
          setFormTouched(false);
        }}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setCreateOpen(false);
                setFormTouched(false);
              }}
            >
              Abbrechen
            </Button>
            <Button icon={<Plus size={16} />} onClick={() => void submitCreate()} loading={saving}>
              Spule anlegen
            </Button>
          </>
        }
      >
        <p className="card-text">
          Legt eine neue Spule in Bambuddy an. Material und Füllgewicht sind Pflicht, alle anderen Angaben optional.
        </p>
        <div className="form-grid">
          <TextField
            label="Material *"
            placeholder="z. B. PLA, PETG, ABS"
            value={form.material}
            onChange={(e) => setForm({ ...form, material: e.target.value.toUpperCase() })}
            error={formTouched && !form.material.trim() ? 'Bitte ein Material angeben.' : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <TextField
            label="Subtyp"
            placeholder="z. B. Basic, Matte, HF"
            value={form.subtype}
            onChange={(e) => setForm({ ...form, subtype: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
          <TextField
            label="Marke"
            placeholder="z. B. Bambu Lab, eSUN"
            value={form.brand}
            onChange={(e) => setForm({ ...form, brand: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
          <TextField
            label="Farbname"
            placeholder="z. B. Jade White"
            value={form.color_name}
            onChange={(e) => setForm({ ...form, color_name: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
          <label className="field">
            <span className="field-label">Farbe (Hex)</span>
            <div className="sd-color-field">
              <input type="color" className="sd-color-input" value={hex || '#888888'} onChange={(e) => setForm({ ...form, color_hex: e.target.value.toUpperCase() })} />
              <input
                className="input mono-input"
                value={form.color_hex}
                onChange={(e) => setForm({ ...form, color_hex: e.target.value })}
                placeholder="#22C55E"
                spellCheck={false}
              />
            </div>
            <span className="field-hint">Wird als RRGGBB an Bambuddy übermittelt.</span>
          </label>
          <TextField
            label="Füllgewicht (g) *"
            type="number"
            min={1}
            step={1}
            value={form.label_weight}
            onChange={(e) => setForm({ ...form, label_weight: e.target.value })}
            error={formTouched && (!Number.isFinite(weightNum) || weightNum <= 0) ? 'Bitte ein Gewicht größer 0 g angeben.' : undefined}
          />
        </div>
        {formError && <Callout tone="warning" title="Eingaben prüfen">{formError}</Callout>}
      </Modal>

      <Modal
        open={Boolean(archiveTarget)}
        title={archiveTarget ? `Spule #${archiveTarget.id} archivieren?` : 'Spule archivieren?'}
        onClose={() => setArchiveTarget(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setArchiveTarget(null)}>
              Abbrechen
            </Button>
            <Button variant="danger" icon={<Archive size={16} />} onClick={() => void confirmArchive()}>
              Archivieren
            </Button>
          </>
        }
      >
        {archiveTarget && (
          <p>
            Die Spule <strong>#{archiveTarget.id} · {archiveTarget.material} {archiveTarget.subtype} · {archiveTarget.color_name || archiveTarget.color_hex}</strong> wird aus dem aktiven Inventar entfernt und in Bambuddy archiviert. Das kann nicht rückgängig gemacht werden.
          </p>
        )}
      </Modal>
    </>
  );
}
