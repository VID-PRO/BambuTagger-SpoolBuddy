import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { HttpBackend, probeDevice, type Backend } from './backend';
import { MockBackend } from './mock';
import type { InventoryResponse, JsonObject, StatusResponse } from './types';

const DEVICE_KEY = 'spoolbuddy.remoteDevice';

export interface ToastItem {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
}

interface SpoolBuddyContextValue {
  ready: boolean;
  backend: Backend | null;
  mode: 'live' | 'remote' | 'demo';
  status: StatusResponse | null;
  inventory: InventoryResponse | null;
  connected: boolean;
  lastError: string | null;
  toasts: ToastItem[];
  toast(text: string, kind?: ToastItem['kind']): void;
  dismissToast(id: number): void;
  refresh(): Promise<void>;
  refreshInventory(): Promise<void>;
  act(path: string, payload?: JsonObject, okMsg?: string): Promise<boolean>;
  forwardInventorySearch(query: string, ids: number[]): Promise<void>;
  connectRemote(url: string): Promise<boolean>;
  switchToDemo(): void;
}

const SpoolBuddyContext = createContext<SpoolBuddyContextValue | null>(null);

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function SpoolBuddyProvider({ children }: { children: React.ReactNode }) {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [connected, setConnected] = useState(true);
  const [lastError, setLastError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const failRef = useRef(0);
  const toastId = useRef(1);
  const backendRef = useRef<Backend | null>(null);
  backendRef.current = backend;

  const toast = useCallback((text: string, kind: ToastItem['kind'] = 'info') => {
    const id = toastId.current++;
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4200);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  // ---- backend detection -------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const forcedDemo = params.get('demo') === '1';
      const paramDevice = params.get('device');
      try {
        if (paramDevice) localStorage.setItem(DEVICE_KEY, paramDevice);
        if (forcedDemo) localStorage.removeItem(DEVICE_KEY);
      } catch {
        /* ignore */
      }
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(DEVICE_KEY);
      } catch {
        /* ignore */
      }
      const candidates: { base: string; kind: 'remote' | 'live' }[] = [];
      if (saved && !forcedDemo) candidates.push({ base: saved, kind: 'remote' });
      if (/^https?:$/.test(window.location.protocol) && !forcedDemo) candidates.push({ base: '', kind: 'live' });

      let found: Backend | null = null;
      for (const c of candidates) {
        if (c.base && c.base.replace(/\/+$/, '') === window.location.origin) continue;
        const meta = await probeDevice(c.base, c.kind === 'live' ? 2500 : 1600);
        if (meta) {
          found = new HttpBackend(c.base, c.kind);
          break;
        }
      }
      if (!found) found = await MockBackend.create();
      if (!cancelled) setBackend(found);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- initial load + polling --------------------------------------------
  useEffect(() => {
    if (!backend) return;
    let cancelled = false;
    failRef.current = 0;
    (async () => {
      try {
        const st = await backend.getStatus();
        if (!cancelled) {
          setStatus(st);
          setConnected(true);
        }
      } catch (e) {
        if (!cancelled) setLastError(errText(e));
      }
      try {
        const inv = await backend.getInventory();
        if (!cancelled) setInventory(inv);
      } catch {
        /* inventory loads on next poll */
      }
      if (!cancelled) setReady(true);
    })();

    let stopped = false;
    let statusTimer = 0;
    let invTimer = 0;
    const tickStatus = async () => {
      if (stopped) return;
      if (document.hidden) {
        statusTimer = window.setTimeout(tickStatus, 800);
        return;
      }
      try {
        const s = await backend.getStatus();
        if (stopped) return;
        failRef.current = 0;
        setStatus(s);
        setConnected(true);
        setLastError(null);
      } catch (e) {
        failRef.current++;
        if (failRef.current >= 2 && !stopped) {
          setConnected(false);
          setLastError(errText(e));
        }
      }
      if (!stopped) statusTimer = window.setTimeout(tickStatus, backend.kind === 'demo' ? 450 : 1200);
    };
    const tickInventory = async () => {
      if (stopped) return;
      if (!document.hidden) {
        try {
          const inv = await backend.getInventory();
          if (!stopped) setInventory(inv);
        } catch {
          /* ignore */
        }
      }
      if (!stopped) invTimer = window.setTimeout(tickInventory, 3000);
    };
    statusTimer = window.setTimeout(tickStatus, 200);
    invTimer = window.setTimeout(tickInventory, 1200);
    const onVisible = () => {
      if (!document.hidden) {
        window.clearTimeout(statusTimer);
        window.clearTimeout(invTimer);
        void tickStatus();
        void tickInventory();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      stopped = true;
      window.clearTimeout(statusTimer);
      window.clearTimeout(invTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [backend]);

  const refresh = useCallback(async () => {
    const b = backendRef.current;
    if (!b) return;
    try {
      const s = await b.getStatus();
      setStatus(s);
      setConnected(true);
      setLastError(null);
    } catch (e) {
      setLastError(errText(e));
    }
  }, []);

  const refreshInventory = useCallback(async () => {
    const b = backendRef.current;
    if (!b) return;
    try {
      const inv = await b.getInventory();
      setInventory(inv);
    } catch (e) {
      toast(errText(e), 'error');
    }
  }, [toast]);

  const act = useCallback(
    async (path: string, payload: JsonObject = {}, okMsg?: string) => {
      const b = backendRef.current;
      if (!b) return false;
      try {
        const r = await b.action(path, payload);
        toast(okMsg || r.message || 'Ausgeführt', 'ok');
        window.setTimeout(() => void refresh(), 250);
        window.setTimeout(() => void refreshInventory(), 400);
        return true;
      } catch (e) {
        toast(errText(e), 'error');
        return false;
      }
    },
    [refresh, refreshInventory, toast],
  );

  const forwardInventorySearch = useCallback(async (query: string, ids: number[]) => {
    const b = backendRef.current;
    if (!b || b.kind === 'demo') return;
    try {
      await b.action('/api/actions/buddysearch-search', { query, ids });
    } catch {
      /* BuddySearch forwarding must never disturb the inventory UI */
    }
  }, []);

  const connectRemote = useCallback(
    async (url: string) => {
      const cleaned = url.trim().replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(cleaned)) {
        toast('Bitte eine vollständige Adresse angeben, z. B. http://192.168.1.87', 'error');
        return false;
      }
      const meta = await probeDevice(cleaned, 2500);
      if (!meta) {
        toast(`Kein SpoolBuddy unter ${cleaned} erreichbar.`, 'error');
        return false;
      }
      try {
        localStorage.setItem(DEVICE_KEY, cleaned);
      } catch {
        /* ignore */
      }
      setReady(false);
      setStatus(null);
      setInventory(null);
      setBackend(new HttpBackend(cleaned, 'remote'));
      toast(`Mit ${meta.name} unter ${cleaned} verbunden`, 'ok');
      return true;
    },
    [toast],
  );

  const switchToDemo = useCallback(() => {
    try {
      localStorage.removeItem(DEVICE_KEY);
    } catch {
      /* ignore */
    }
    (async () => {
      const mock = await MockBackend.create();
      setReady(false);
      setStatus(null);
      setInventory(null);
      setBackend(mock);
    })();
  }, []);

  const value: SpoolBuddyContextValue = useMemo(
    () => ({
      ready,
      backend,
      mode: backend?.kind ?? 'demo',
      status,
      inventory,
      connected,
      lastError,
      toasts,
      toast,
      dismissToast,
      refresh,
      refreshInventory,
      act,
      forwardInventorySearch,
      connectRemote,
      switchToDemo,
    }),
    [ready, backend, status, inventory, connected, lastError, toasts, toast, dismissToast, refresh, refreshInventory, act, forwardInventorySearch, connectRemote, switchToDemo],
  );

  return <SpoolBuddyContext.Provider value={value}>{children}</SpoolBuddyContext.Provider>;
}

export function useSpoolBuddy(): SpoolBuddyContextValue {
  const ctx = useContext(SpoolBuddyContext);
  if (!ctx) throw new Error('useSpoolBuddy must be used inside SpoolBuddyProvider');
  return ctx;
}
