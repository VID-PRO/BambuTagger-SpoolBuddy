import wordmarkUrl from '../assets/bambutagger-klein.png';
import type { StatusResponse } from '../lib/types';

const BG = '#1A1A1A';
const BAR = '#2D2D2D';
const BORDER = '#3D3D3D';
const TEXT = '#F5F5F5';
const MUTED = '#A0A0A0';
const DIM = '#808080';
const ACCENT = '#00C64D';
const ACCENT_DARK = '#00AE42';
const ACCENT_BG = '#14361F';
const AMBER = '#E0A030';
const RED = '#F44336';
const RED_SOFT = '#FF8888';
const RED_BG = '#3A1A1A';
const FONT = 'Poppins, "Segoe UI", sans-serif';

function clip(text: string, max: number): string {
  const t = String(text ?? '');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function normalizeHex(input: string | undefined): string {
  const raw = (input || '').replace(/^#/, '').trim();
  if (raw.length < 6 || !/^[0-9a-fA-F]{6}/.test(raw)) return ACCENT;
  return `#${raw.slice(0, 6)}`;
}

function isDark(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 48;
}

function backendTone(state: string): { label: string; color: string } {
  switch (state) {
    case 'registered':
      return { label: 'Connected', color: ACCENT };
    case 'connecting':
      return { label: 'Connecting', color: AMBER };
    case 'error':
      return { label: 'Error', color: RED };
    default:
      return { label: 'Offline', color: DIM };
  }
}

function Header({
  title,
  status,
}: {
  title: string;
  status: StatusResponse;
}) {
  const wifiOk = status.meta.wifi_connected;
  const backendOk = status.backend_state === 'registered';
  const scaleOk = Boolean(status.meta.has_scale) && status.weight.ok;
  const nfcOk = Boolean(status.meta.has_nfc) && status.nfc_ok;
  return (
    <>
      <rect x={0} y={0} width={800} height={40} fill={BAR} />
      <rect x={0} y={39} width={800} height={1} fill={BORDER} />
      <image href={wordmarkUrl} x={10} y={8} width={110} height={22} preserveAspectRatio="xMinYMid meet" />
      <text x={400} y={25} fill={TEXT} fontSize={16} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        {clip(title, 46)}
      </text>
      {/* WiFi */}
      <svg x={668} y={8} width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={wifiOk ? ACCENT : AMBER} strokeWidth={2.4} strokeLinecap="round">
        <path d="M2.5 8.5a15 15 0 0 1 19 0" />
        <path d="M5.5 12a10.5 10.5 0 0 1 13 0" />
        <path d="M8.5 15.5a6 6 0 0 1 7 0" />
        <circle cx="12" cy="19" r="1.2" fill={wifiOk ? ACCENT : AMBER} stroke="none" />
      </svg>
      {/* Backend cloud */}
      <g transform="translate(700,8)" opacity={1}>
        <path
          d="M8 18h9a4.5 4.5 0 0 0 .8-8.9A6.5 6.5 0 0 0 5.4 7.7 5 5 0 0 0 8 18z"
          fill={backendOk ? ACCENT : 'none'}
          stroke={backendOk ? ACCENT : DIM}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <path d="M8.5 12.5l2.2 2.2 4.3-4.6" fill="none" stroke={backendOk ? BAR : DIM} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* Scale */}
      <g transform="translate(732,8)">
        <path d="M12 3v18M5 21h14M4 8h16M4 8l-3 7h6zM20 8l3 7h-6z" fill="none" stroke={scaleOk ? ACCENT : DIM} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* NFC */}
      <g transform="translate(764,8)">
        <rect x={2} y={2} width={20} height={20} rx={4} fill="none" stroke={nfcOk ? ACCENT : DIM} strokeWidth={2.2} />
        <path d="M10 7v10M14 7l0 10M7 9c2 2 2 4 0 6M17 9c-2 2-2 4 0 6" fill="none" stroke={nfcOk ? ACCENT : DIM} strokeWidth={1.8} strokeLinecap="round" />
      </g>
    </>
  );
}

function GearIcon({ cx, cy, color }: { cx: number; cy: number; color: string }) {
  const spokes = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return {
      x1: cx + Math.cos(a) * 5.5,
      y1: cy + Math.sin(a) * 5.5,
      x2: cx + Math.cos(a) * 8.5,
      y2: cy + Math.sin(a) * 8.5,
    };
  });
  return (
    <g>
      <circle cx={cx} cy={cy} r={5.5} fill="none" stroke={color} strokeWidth={2.5} />
      <circle cx={cx} cy={cy} r={2} fill={color} />
      {spokes.map((l, i) => (
        <line key={i} {...l} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
      ))}
    </g>
  );
}

function NavBar() {
  const tabs = ['Home', 'Printer', 'AMS', 'Write', 'Inventory', 'Scale', 'Settings'];
  const tabW = 800 / 7;
  return (
    <>
      <rect x={0} y={432} width={800} height={48} fill={BAR} />
      {tabs.map((label, i) => {
        const x = i * tabW;
        const cx = x + tabW / 2;
        const active = i === 0;
        const bg = active ? BG : BAR;
        const c = active ? ACCENT : DIM;
        return (
          <g key={label}>
            {active ? <rect x={x} y={432} width={tabW} height={48} fill={BG} /> : null}
            {i === 0 ? (
              <path d={`M${cx} 440l10 9v11h-7v-6h-6v6h-7v-11z`} fill={c} />
            ) : null}
            {i === 1 ? (
              <g fill="none" stroke={c} strokeWidth={1.8} strokeLinejoin="round">
                <rect x={cx - 8} y={443} width={16} height={13} rx={2} />
                <path d={`M${cx - 4} 443v-4h8v4M${cx - 5} 449h10M${cx - 5} 452h7`} strokeLinecap="round" />
              </g>
            ) : null}
            {i === 2 ? (
              <g fill={c}>
                {[0, 1, 2].map((col) => (
                  <rect key={col} x={cx - 10 + col * 7} y={442} width={5} height={5} rx={1.2} />
                ))}
                {[0, 1, 2].map((col) => (
                  <rect key={`b${col}`} x={cx - 10 + col * 7} y={449} width={5} height={5} rx={1.2} />
                ))}
              </g>
            ) : null}
            {i === 3 ? (
              <g fill="none" stroke={c} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
                <rect x={cx - 8} y={441} width={16} height={16} rx={3} />
                <path d={`M${cx - 4} 447c2 2 2 4 0 6M${cx + 4} 447c-2 2-2 4 0 6M${cx} 446v8`} />
              </g>
            ) : null}
            {i === 4 ? (
              <g fill="none" stroke={c} strokeWidth={1.9} strokeLinejoin="round">
                <rect x={cx - 9} y={443} width={18} height={6} rx={1.5} />
                <rect x={cx - 8} y={449} width={16} height={8} rx={1.5} />
                <path d={`M${cx - 2} 450v4M${cx + 2} 450v4`} strokeLinecap="round" />
              </g>
            ) : null}
            {i === 5 ? (
              <g fill="none" stroke={c} strokeWidth={1.9} strokeLinejoin="round">
                <path d={`M${cx - 10} 455h20l-4-12h-12z`} />
                <path d={`M${cx - 5} 448h10M${cx} 443v12`} strokeLinecap="round" />
                <path d={`M${cx - 7} 458l7-5 7 5`} />
              </g>
            ) : null}
            {i === 6 ? <GearIcon cx={cx} cy={448} color={c} /> : null}
            <text x={cx} y={472} fill={c} fontSize={11} fontWeight={600} fontFamily={FONT} textAnchor="middle">
              {label}
            </text>
          </g>
        );
      })}
    </>
  );
}

function StatusStrip({ text, tone }: { text: string; tone: string }) {
  return (
    <>
      <rect x={0} y={400} width={800} height={26} fill={BAR} />
      <rect x={0} y={400} width={800} height={1} fill={BORDER} />
      <rect x={0} y={425} width={800} height={1} fill={BORDER} />
      <circle cx={14} cy={413} r={4} fill={tone} />
      <text x={400} y={418} fill={tone} fontSize={12} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        {clip(text, 58)}
      </text>
    </>
  );
}

function SpoolCardScreen({ s, title }: { s: StatusResponse; title: string }) {
  const f = s.current_filament;
  const color = normalizeHex(f.color_hex);
  const barColor = isDark(color) ? ACCENT : color;
  const label = Math.max(0, Number(f.label_weight_g) || 0);
  const used = Math.max(0, Number(f.weight_used_g) || 0);
  const remaining = label > 0 ? Math.max(0, label - used) : 0;
  const pct = label > 0 ? Math.max(0, Math.min(100, Math.round((remaining / label) * 100))) : 0;
  const core = Math.max(0, Number(f.core_weight_g) || 0);
  const mainName = [f.brand, f.material_type, f.subtype].filter(Boolean).join(' ') || f.spool_name || 'Spool';
  const colorName = f.color_name || (f.color_hex ? `#${f.color_hex.replace(/^#/, '').slice(0, 6).toUpperCase()}` : '');
  const grams = Math.max(0, Math.round(Number(s.weight.grams) || 0));
  const gross = remaining + core;
  const backend = backendTone(s.backend_state);
  const statusTone = s.health.backend ? ACCENT : AMBER;
  return (
    <svg className="sb-display-svg" viewBox="0 0 800 480" role="img" aria-label="SpoolBuddy Display">
      <rect x={0} y={0} width={800} height={480} fill={BG} />
      <Header title={title} status={s} />

      {/* Top tag row */}
      <g transform="translate(12,58)">
        <rect x={0} y={0} width={28} height={28} rx={6} fill="none" stroke={DIM} strokeWidth={2.2} />
        <path d="M9 8v12M14 8v12M19 8v12" stroke={DIM} strokeWidth={1.8} strokeLinecap="round" />
        <text x={38} y={20} fill={TEXT} fontSize={13} fontWeight={600} fontFamily={FONT}>
          1
        </text>
        <text x={50} y={20} fill={DIM} fontSize={14} fontFamily={FONT}>
          ›
        </text>
      </g>
      <text x={790} y={76} fill={AMBER} fontSize={14} fontFamily={FONT} textAnchor="end">
        60s
      </text>

      {/* Spool ring */}
      <circle cx={400} cy={142} r={46} fill={color} stroke={isDark(color) ? BORDER : 'none'} strokeWidth={isDark(color) ? 2 : 0} />
      <circle cx={400} cy={142} r={18} fill={BG} />
      <circle cx={400} cy={142} r={46} fill="none" stroke={BAR} strokeOpacity={0.35} strokeWidth={2} />

      <text x={400} y={204} fill={TEXT} fontSize={24} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        {clip(mainName, 30)}
      </text>
      <text x={400} y={234} fill={TEXT} fontSize={18} fontFamily={FONT} textAnchor="middle">
        {clip(colorName, 34)}
      </text>
      <text x={400} y={262} fill={MUTED} fontSize={16} fontFamily={FONT} textAnchor="middle">
        {label > 0 ? `${remaining}g (${pct}%)` : 'Weight unknown'}
      </text>

      <text x={786} y={204} fill={MUTED} fontSize={14} fontFamily={FONT} textAnchor="end">
        #{f.spool_id}
      </text>

      {/* Progress bar */}
      <rect x={120} y={278} width={560} height={10} rx={5} fill={BORDER} />
      <rect x={120} y={278} width={(560 * pct) / 100} height={10} rx={5} fill={barColor} />

      {/* Action buttons */}
      <rect x={8} y={336} width={260} height={54} rx={6} fill={ACCENT_BG} stroke={ACCENT} strokeWidth={1} />
      <text x={138} y={358} fill={ACCENT} fontSize={15} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        Quick Weight
      </text>
      <text x={138} y={378} fill={ACCENT} fontSize={13} fontFamily={FONT} textAnchor="middle">
        {s.weight.has_scale && s.weight.ok ? `${grams}g (${gross}g)` : 'No scale'}
      </text>

      <rect x={274} y={336} width={250} height={54} rx={6} fill={BAR} stroke={BORDER} strokeWidth={1} />
      <text x={399} y={368} fill={ACCENT} fontSize={16} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        Print Label
      </text>

      <rect x={530} y={336} width={262} height={54} rx={6} fill={RED_BG} stroke={RED} strokeWidth={1} />
      <text x={661} y={368} fill={RED_SOFT} fontSize={16} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        Done
      </text>

      <StatusStrip
        text={s.status_message || `Spool ${mainName}`}
        tone={statusTone}
      />
      <NavBar />
    </svg>
  );
}

function HomeIdleScreen({ s, title }: { s: StatusResponse; title: string }) {
  const backend = backendTone(s.backend_state);
  const scaleOk = s.weight.has_scale && s.weight.ok;
  const trays = s.ams_units.flatMap((u) => u.trays).filter((t) => t.present);
  const materials = new Set(trays.map((t) => t.material_type).filter(Boolean)).size;
  const brands = new Set(trays.map((t) => t.brand).filter(Boolean)).size;
  const selectedPrinter = s.printers.find((p) => p.id === s.selected_printer_id);
  const nfcText = s.nfc_state_present
    ? s.last_tag_uid
      ? s.last_tag_uid.toUpperCase()
      : s.spool_selected
        ? s.current_filament.spool_name || 'Tag'
        : 'Tag'
    : 'N/A';
  const statusTone = s.health.backend ? ACCENT : AMBER;
  return (
    <svg className="sb-display-svg" viewBox="0 0 800 480" role="img" aria-label="SpoolBuddy Display">
      <rect x={0} y={0} width={800} height={480} fill={BG} />
      <Header title={title} status={s} />

      {/* Summary tiles */}
      <rect x={8} y={46} width={252} height={84} rx={8} fill={BAR} />
      <text x={134} y={86} fill={TEXT} fontSize={26} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        {s.inventory_count}
      </text>
      <text x={134} y={110} fill={MUTED} fontSize={14} fontFamily={FONT} textAnchor="middle">
        Spools
      </text>

      <rect x={270} y={46} width={252} height={84} rx={8} fill={BAR} />
      <text x={396} y={86} fill={TEXT} fontSize={26} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        {materials}
      </text>
      <text x={396} y={110} fill={MUTED} fontSize={14} fontFamily={FONT} textAnchor="middle">
        Materials
      </text>

      <rect x={532} y={46} width={260} height={84} rx={8} fill={BAR} />
      <text x={662} y={86} fill={TEXT} fontSize={26} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        {brands}
      </text>
      <text x={662} y={110} fill={MUTED} fontSize={14} fontFamily={FONT} textAnchor="middle">
        Brands
      </text>

      {/* Left status card */}
      <rect x={8} y={142} width={380} height={246} rx={8} fill={BAR} />
      <circle cx={30} cy={174} r={5} fill={backend.color} />
      <text x={44} y={180} fill={backend.color} fontSize={17} fontWeight={600} fontFamily={FONT}>
        {backend.label}
      </text>
      <text x={24} y={214} fill={MUTED} fontSize={14} fontFamily={FONT}>
        Scale weight
      </text>
      <text x={372} y={214} fill={TEXT} fontSize={16} fontWeight={600} fontFamily={FONT} textAnchor="end">
        {scaleOk ? `${s.weight.grams.toFixed(1)} g` : 'N/A'}
      </text>
      <text x={24} y={246} fill={MUTED} fontSize={14} fontFamily={FONT}>
        NFC
      </text>
      <text x={372} y={246} fill={nfcText === 'N/A' ? MUTED : ACCENT} fontSize={16} fontWeight={600} fontFamily={FONT} textAnchor="end">
        {clip(nfcText, 24)}
      </text>
      {selectedPrinter ? (
        <g>
          <rect x={16} y={270} width={356} height={34} rx={17} fill={ACCENT_BG} stroke={ACCENT} strokeWidth={1} />
          <circle cx={34} cy={287} r={5} fill={ACCENT} />
          <text x={48} y={292} fill={TEXT} fontSize={14} fontWeight={600} fontFamily={FONT}>
            {clip(selectedPrinter.name, 28)}
          </text>
        </g>
      ) : null}
      {s.printers
        .filter((p) => p.id !== s.selected_printer_id)
        .slice(0, 3)
        .map((p, i) => (
          <g key={p.id}>
            <rect x={16} y={310 + i * 34} width={356} height={30} rx={15} fill={BAR} stroke={BORDER} strokeWidth={1} />
            <circle cx={34} cy={325 + i * 34} r={4} fill={p.online ? ACCENT : RED} />
            <text x={48} y={330 + i * 34} fill={TEXT} fontSize={13} fontFamily={FONT}>
              {clip(p.name, 30)}
            </text>
          </g>
        ))}

      {/* Right hint card */}
      <rect x={400} y={142} width={392} height={246} rx={8} fill={BAR} />
      <text x={596} y={232} fill={ACCENT} fontSize={22} fontWeight={600} fontFamily={FONT} textAnchor="middle">
        Ready to scan
      </text>
      <text x={596} y={262} fill={MUTED} fontSize={14} fontFamily={FONT} textAnchor="middle">
        Place a spool on the scale to identify it.
      </text>
      <text x={596} y={284} fill={MUTED} fontSize={14} fontFamily={FONT} textAnchor="middle">
        NFC tag will be read automatically.
      </text>

      <StatusStrip text={s.status_message || 'System Ready'} tone={statusTone} />
      <NavBar />
    </svg>
  );
}

/** 800×480 console display preview mirroring the SpoolBuddy touchscreen UI. */
export function SpoolBuddyDisplayPreview({ status }: { status: StatusResponse }) {
  const f = status.current_filament;
  const showSpool = status.spool_selected && f.spool_id > 0;
  const selectedPrinter = status.printers.find((p) => p.id === status.selected_printer_id);
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const title = `${selectedPrinter?.name || status.meta.name || 'SpoolBuddy'} - ${hhmm}`;
  return (
    <>
      <div className="sb-display-stage" aria-label="Display-Vorschau">
        <div className="sb-display-frame">
          {showSpool ? <SpoolCardScreen s={status} title={title} /> : <HomeIdleScreen s={status} title={title} />}
        </div>
      </div>
      <div className="sb-display-caption">
        <span>Display-Vorschau</span>
        <span>800 × 480 · {showSpool ? 'Spule' : 'Start'}</span>
      </div>
    </>
  );
}
