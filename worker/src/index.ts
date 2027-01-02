import type { Env } from './env.ts';
import { vapidKeys } from './push.ts';
import { isEmail } from './validate.ts';

export { Account } from './account.ts';
export { Keys } from './push.ts';

const MAX_BODY = 1_500_000, PIECE = /^\/files\/[\w~-]{6,80}\/\d{1,2}$/;
/** Where the Mac and Windows apps load from. */
const DESKTOP = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];

function allowedOrigin(req: Request, env: Env): string | null {
  const origin = req.headers.get('Origin');
  if (!origin) return null;
  const list = [new URL(req.url).origin, ...DESKTOP, ...(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)];
  return list.includes(origin) ? origin : null;
}

function finish(res: Response, origin: string | null): Response {
  const out = new Response(res.body, res);
  out.headers.set('Vary', 'Origin');
  out.headers.set('X-Content-Type-Options', 'nosniff');
  if (origin) out.headers.set('Access-Control-Allow-Origin', origin);
  return out;
}
const fail = (status: number, error: string) => Response.json({ error }, { status });

const mayHaveAccount = (email: string, env: Env) => {
  const list = (env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((s) => s.trim());
  return list.includes('*') || list.includes(email);
};

/** One home or phone usually owns a whole IPv6 /64, so count it as one address. */
export function network(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const full = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return full.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

/** Reads a request body, giving up as soon as it is too big instead of holding all of it. */
async function readBody(req: Request): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader(), got: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > MAX_BODY) { await reader.cancel(); return null; }
    got.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const g of got) { out.set(g, at); at += g.length; }
  return out;
}

async function handle(req: Request, env: Env, path: string): Promise<Response> {
  const ip = network(req.headers.get('CF-Connecting-IP') || 'local');
  if (path === '/push/key' && req.method === 'GET') return Response.json({ key: (await vapidKeys(env)).publicKey });
  if (path === '/health') return Response.json({ ok: true });

  const isAuth = path.startsWith('/auth/');
  const limiter = isAuth ? env.AUTH_LIMIT : env.API_LIMIT;
  if (limiter && !(await limiter.limit({ key: ip })).success) return fail(429, 'Too many requests. Wait a minute, then try again.');

  let body: string | Uint8Array<ArrayBuffer> | undefined;
  if (req.method === 'POST') {
    if (+(req.headers.get('Content-Length') || 0) > MAX_BODY) return fail(413, 'Too large');
    const bytes = await readBody(req);
    if (bytes === null) return fail(413, 'Too large');
    body = PIECE.test(path) ? (bytes as Uint8Array<ArrayBuffer>) : new TextDecoder().decode(bytes);
  }
  const headers = new Headers({ 'X-Client-IP': ip });
  // Calendar apps can't sign in, so this address carries its own long secret. It only ever reads.
  const feed = /^\/calendar\/([0-9a-f]{64})\.([\w-]{43})\.ics$/.exec(path);
  if (feed) {
    if (req.method !== 'GET') return fail(405, 'Not allowed');
    headers.set('X-Session-Secret', feed[2]);
    try { return await env.ACCOUNT.get(env.ACCOUNT.idFromString(feed[1])).fetch(new Request('https://account/calendar', { headers })); } catch { return fail(404, 'Not found'); }
  }
  let stub: DurableObjectStub;

  if (isAuth) {
    if (req.method !== 'POST') return fail(405, 'Not allowed');
    let data: Record<string, unknown>;
    try { data = JSON.parse(body as string); } catch { return fail(400, 'Bad request'); }
    const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (!isEmail(email)) return fail(400, 'Enter a full email address.');
    if (!mayHaveAccount(email, env)) {
      if (!env.ALLOWED_EMAILS) return fail(503, "This planner isn't set up yet: ALLOWED_EMAILS is empty on the server.");
      // Answer as if it were allowed, and about as slowly, so strangers can't find out who has an account.
      await scheduler.wait(150 + Math.random() * 450);
      if (path === '/auth/start') return Response.json({ ok: true });
      if (path === '/auth/login') return fail(401, "That email and password don't match an account.");
      return fail(400, "That code isn't right or has expired. Check it, or send a new one.");
    }
    body = JSON.stringify({ ...data, email });
    stub = env.ACCOUNT.get(env.ACCOUNT.idFromName(email));
  } else {
    // Browsers can't set headers on a WebSocket, so the token travels as a subprotocol, never in the URL.
    const viaSocket = req.headers.get('Sec-WebSocket-Protocol')?.split(',').map((s) => s.trim()).find((s) => s.startsWith('t.'))?.slice(2);
    const token = path === '/live' ? viaSocket : req.headers.get('Authorization')?.replace(/^Bearer /, '');
    const m = /^([0-9a-f]{64})\.([\w-]{43})$/.exec(token || '');
    if (!m) return fail(401, 'Signed out');
    try { stub = env.ACCOUNT.get(env.ACCOUNT.idFromString(m[1])); } catch { return fail(401, 'Signed out'); }
    headers.set('X-Session-Secret', m[2]);
    if (path === '/live') headers.set('Upgrade', req.headers.get('Upgrade') || '');
  }
  return stub.fetch(new Request(`https://account${path}`, { method: req.method, headers, body }));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    // Proves to Android that this site and the OnTime APK belong together.
    if (url.pathname === '/.well-known/assetlinks.json') {
      const prints = (env.ANDROID_CERT_SHA256 || '').split(',').map((s) => s.trim()).filter(Boolean);
      return Response.json(prints.length ? [{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: 'app.ontime.planner', sha256_cert_fingerprints: prints },
      }] : []);
    }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : fail(404, 'Not found');

    const origin = allowedOrigin(req, env);
    if (req.headers.get('Origin') && !origin) return fail(403, "This site isn't on the server's allowed list.");
    if (req.method === 'OPTIONS') {
      return finish(new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400',
      } }), origin);
    }
    const res = await handle(req, env, url.pathname.slice(4));
    return res.status === 101 ? res : finish(res, origin);
  },
} satisfies ExportedHandler<Env>;
