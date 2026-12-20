/** Formatting helpers shared by the pages. */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} T ${h} Std`;
  if (h > 0) return `${h} Std ${m} Min`;
  return `${m} Min ${s % 60} Sek`;
}

export function normalizeHex(hex: string | undefined | null): string | null {
  if (!hex) return null;
  let h = hex.trim();
  if (!h) return null;
  if (h.startsWith('#')) h = h.slice(1);
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return `#${h.toLowerCase()}`;
}

export function formatGrams(value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  return `${(Math.round(value * 10) / 10).toFixed(1)} g`;
}

export function formatTemp(value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  return `${Math.round(value)} °C`;
}

export function formatEta(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return 'unter 1 Min';
  if (m < 60) return `${m} Min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} Std` : `${h} Std ${rest} Min`;
}

export function stateLabelDe(state: string): string {
  switch (state) {
    case 'IDLE':
      return 'Bereit';
    case 'PREPARE':
      return 'Vorbereitung';
    case 'RUNNING':
      return 'Druckt';
    case 'PAUSE':
      return 'Pausiert';
    case 'FINISH':
      return 'Fertig';
    case 'FAILED':
      return 'Fehlgeschlagen';
    default:
      return state || 'Unbekannt';
  }
}

export function backendLabel(state: string): string {
  switch (state) {
    case 'registered':
      return 'Registriert';
    case 'connecting':
      return 'Verbinde …';
    case 'error':
      return 'Fehler';
    default:
      return 'Getrennt';
  }
}
