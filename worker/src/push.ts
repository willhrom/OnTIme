import { DurableObject } from 'cloudflare:workers';
import { b64u, concat, unb64u, utf8 } from './crypto.ts';
import type { Env } from './env.ts';

export interface PushTarget { endpoint: string; p256dh: string; auth: string }
interface VapidKeys { publicKey: string; jwk: JsonWebKey }

/** Creates the push signing key once and keeps it, so nobody has to generate or paste one. */
export class Keys extends DurableObject<Env> {
  async vapid(): Promise<VapidKeys> {
    const have = await this.ctx.storage.get<VapidKeys>('vapid');
    if (have) return have;
    return this.ctx.blockConcurrencyWhile(async () => {
      const again = await this.ctx.storage.get<VapidKeys>('vapid');
      if (again) return again;
      const made = await generateVapid();
      await this.ctx.storage.put('vapid', made);
      return made;
    });
  }
}

export async function generateVapid(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    publicKey: b64u((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
    jwk: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
  };
}

export const vapidKeys = (env: Env) => env.KEYS.get(env.KEYS.idFromName('keys')).vapid();

/** Only real browser push services, so a sign-in can't be used to make the server call other addresses. */
export function isPushService(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || u.port || u.username || endpoint.length > 1000) return false;
  const h = u.hostname;
  return h === 'fcm.googleapis.com' || h.endsWith('.push.services.mozilla.com')
    || h.endsWith('.push.apple.com') || h.endsWith('.notify.windows.com');
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, len: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

/** Encrypts a message so only the subscribed device can read it (RFC 8291, aes128gcm). */
export async function encrypt(target: PushTarget, plaintext: string): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = unb64u(target.p256dh);
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  // Workers' types call this property $public; the runtime uses the standard name.
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey } as never, pair.privateKey, 256));
  const ikm = await hkdf(unb64u(target.auth), secret, concat(utf8('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0') as Uint8Array<ArrayBuffer>, 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0') as Uint8Array<ArrayBuffer>, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(utf8(plaintext), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([ours.length]), ours, body);
}

export async function vapidHeader(keys: VapidKeys, endpoint: string, subject: string): Promise<string> {
  const part = (o: unknown) => b64u(utf8(JSON.stringify(o)));
  const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject,
  });
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(head));
  return `vapid t=${head}.${b64u(sig)}, k=${keys.publicKey}`;
}

/** 'gone' means the device unsubscribed and should be forgotten. */
export async function sendPush(env: Env, target: PushTarget, payload: object): Promise<'ok' | 'gone' | 'failed'> {
  try {
    const keys = await vapidKeys(env);
    const res = await fetch(target.endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: await vapidHeader(keys, target.endpoint, env.APP_URL || 'https://github.com'),
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: '43200', Urgency: 'high',
      },
      body: await encrypt(target, JSON.stringify(payload)),
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    if (!res.ok) console.warn('push failed', res.status, (await res.text()).slice(0, 200));
    return res.ok ? 'ok' : 'failed';
  } catch (e) {
    console.warn('push error', String(e));
    return 'failed';
  }
}
