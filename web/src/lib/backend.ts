import type { ActionResponse, DeviceMeta, InventoryResponse, JsonObject, StatusResponse } from './types';

export interface Backend {
  kind: 'live' | 'remote' | 'demo';
  baseUrl: string;
  getStatus(): Promise<StatusResponse>;
  getInventory(): Promise<InventoryResponse>;
  action(path: string, payload?: JsonObject): Promise<ActionResponse>;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

async function httpJson<T>(base: string, path: string, init: RequestInit = {}, timeoutMs = 12000): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  if (typeof init.body === 'string' && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(base + path, { ...init, headers, signal: ctrl.signal, cache: 'no-store' });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* not json */
    }
    if (!res.ok) {
      const msg = (data as { error?: string } | null)?.error || `${res.status} ${res.statusText}`;
      throw new ApiError(msg, res.status);
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === 'AbortError') throw new ApiError('Zeitüberschreitung – Gerät antwortet nicht.');
    throw new ApiError((err as Error).message || 'Netzwerkfehler');
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeDevice(base: string, timeoutMs = 1500): Promise<DeviceMeta | null> {
  try {
    return await httpJson<DeviceMeta>(base, '/api/meta', {}, timeoutMs);
  } catch {
    return null;
  }
}

export class HttpBackend implements Backend {
  kind: 'live' | 'remote';
  baseUrl: string;

  constructor(baseUrl: string, kind: 'live' | 'remote') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.kind = kind;
  }

  getStatus() {
    return httpJson<StatusResponse>(this.baseUrl, '/api/status', {}, 6000);
  }
  getInventory() {
    return httpJson<InventoryResponse>(this.baseUrl, '/api/inventory', {}, 6000);
  }
  async action(path: string, payload: JsonObject = {}) {
    const r = await httpJson<ActionResponse>(
      this.baseUrl,
      path,
      { method: 'POST', body: JSON.stringify(payload) },
      12000,
    );
    if (r && r.ok === false) throw new ApiError(r.error || 'Aktion fehlgeschlagen');
    return r;
  }
}
