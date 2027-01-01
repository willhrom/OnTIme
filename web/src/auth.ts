import type { SessionInfo, SyncRequest, SyncResponse } from '../../shared/types.ts';

export const API = (__API__ === 'same-origin' ? location.origin : __API__) + '/api';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, token: string | null, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit', signal: AbortSignal.timeout(20000),
    });
  } catch { throw new ApiError(0, "Can't reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Something went wrong. Try again.');
  return data as T;
}

/**
 * Stretches the password on this device, so the password itself never leaves it.
 * The server only ever sees (and stores a salted hash of) the result.
 */
export async function deriveKey(email: string, password: string): Promise<string> {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: enc.encode('ontime:v1:' + email.trim().toLowerCase()) }, base, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type Ok = { ok: true };
export const api = {
  start: (email: string) => request<Ok>('/auth/start', null, { email }),
  complete: (email: string, code: string, authKey: string, label: string) =>
    request<{ token: string }>('/auth/complete', null, { email, code, authKey, label, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  login: (email: string, authKey: string, label: string, code?: string) =>
    request<{ token?: string; needCode?: true }>('/auth/login', null, { email, authKey, label, code }),
  sync: (t: string, b: SyncRequest) => request<SyncResponse>('/sync', t, b),
  account: (t: string) => request<{ email: string; sessions: SessionInfo[] }>('/account', t),
  logout: (t: string) => request<Ok>('/logout', t, {}),
  endSession: (t: string, id: string) => request<{ sessions: SessionInfo[] }>('/sessions/end', t, { id }),
  password: (t: string, authKey: string, newAuthKey: string) => request<{ sessions: SessionInfo[] }>('/password', t, { authKey, newAuthKey }),
  deleteAccount: (t: string, authKey: string) => request<Ok>('/account/delete', t, { authKey }),
  pushKey: () => request<{ key: string }>('/push/key', null),
  pushOn: (t: string, s: { endpoint: string; p256dh: string; auth: string }) => request<Ok>('/push', t, s),
  pushOff: (t: string, endpoint: string) => request<Ok>('/push/remove', t, { endpoint }),
  feed: (t: string) => request<{ key: string | null }>('/feed', t),
  setFeed: (t: string, on: boolean) => request<{ key: string | null }>('/feed', t, { on }),
  test: (t: string, channel: 'push' | 'email') => request<Ok>('/test', t, { channel }),
};
