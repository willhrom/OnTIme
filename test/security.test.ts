/** Attacks the running backend the way a stranger or a hostile client would. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const PORT = 8798, API = `http://127.0.0.1:${PORT}/api`, ORIGIN = 'https://me.github.io';
let server: ChildProcess, log = '', n = 0;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Locally this header stands in for Cloudflare's; in production visitors can't set it.
const newIp = () => `10.9.${++n >> 8}.${n & 255}`;
async function call(path: string, body?: unknown, token?: string, raw?: string) {
  const res = await fetch(API + path, {
    method: body === undefined && raw === undefined ? 'GET' : 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': newIp(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { status: res.status, data: (await res.json().catch(() => null)) as any };
}
const codes = (to: string) => [...log.matchAll(/MAIL (\{.*\})/g)].map((m) => JSON.parse(m[1])).filter((m) => m.to === to).map((m) => m.subject.split(' ')[0] as string);
const key = () => randomBytes(32).toString('base64url');
async function code(to: string, act: () => Promise<unknown>) {
  const had = codes(to).length; await act();
  for (let i = 0; i < 100 && codes(to).length === had; i++) await wait(30);
  return codes(to).at(-1)!;
}
async function signUp(email: string, authKey: string) {
  const c = await code(email, () => call('/auth/start', { email }));
  return (await call('/auth/complete', { email, code: c, authKey, tz: 'UTC' })).data.token as string;
}

beforeAll(async () => {
  server = spawn('npx', ['wrangler', 'dev', '--config', 'worker/wrangler.jsonc', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', mkdtempSync(join(tmpdir(), 'ontime-')),
    '--show-interactive-dev-session=false', '--var', `ALLOWED_ORIGINS:${ORIGIN}`, '--var', 'ALLOWED_EMAILS:*', '--var', 'EMAIL_PROVIDER:log'], { detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  server.stdout!.on('data', (d) => (log += d)); server.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 400; i++) { if (await fetch(`${API}/health`).then((r) => r.ok, () => false)) return; await wait(200); }
  throw new Error(log);
});
afterAll(() => { try { process.kill(-server.pid!); } catch { /* gone */ } });

test('junk is refused, never a crash', async () => {
  const t = await signUp('junk@x.test', key());
  for (const raw of ['null', '[]', '5', '"x"', '', '{', '['.repeat(5000), '{"ops":{"a":1}}', '{"since":"x","ops":[null,1,"a",{"id":{}},{"id":"aaaaaa","kind":"__proto__","key":"aaaaaa","patch":{}}]}', '{"since":-1e99,"ops":[],"noticesAfter":1e300}'])
    for (const p of ['/sync', '/sessions/end', '/push', '/password', '/feed', '/account/delete', '/auth/login', '/auth/complete'])
      expect((await call(p, undefined, p.startsWith('/auth') ? undefined : t, raw)).status, `${p} ${raw.slice(0, 40)}`).toBeLessThan(500);
  expect(log).not.toContain('request failed');
  expect((await call('/sync', { since: 0, ops: [] }, t)).status).toBe(200);
});

test('an oversized upload is cut off early', { retry: 2 }, async () => {
  const head = `POST /api/sync HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nTransfer-Encoding: chunked\r\n\r\n`, mega = '100000\r\n' + 'a'.repeat(0x100000) + '\r\n';
  // Keeps sending for as long as it is let. Being hung up on can wipe out the reply, so only the cut-off counts here.
  const sent = await new Promise<number>((done) => {
    let mb = 0, over = false;
    const s = connect(PORT, '127.0.0.1', () => {
      s.write(head);
      const more = () => { if (over || mb >= 40 || s.destroyed) { s.destroy(); done(mb); return; } mb++; s.write(mega, () => setTimeout(more, 20)); };
      more();
    });
    s.on('data', () => { over = true; }); s.on('error', () => { over = true; }); s.on('close', () => { over = true; done(mb); });
  });
  expect(sent).toBeLessThan(15);
  // Goes just over the limit, then stops and listens: the refusal comes without waiting for the rest.
  const answer = await new Promise<string>((done) => {
    const s = connect(PORT, '127.0.0.1', () => { s.write(`${head}${mega}${(460_000).toString(16)}\r\n${'a'.repeat(460_000)}\r\n`); });
    const end = (r: string) => { clearTimeout(t); s.destroy(); done(r); }, t = setTimeout(() => end('no reply'), 10_000);
    s.once('data', (d) => end(d.toString())); s.on('error', (e) => end(String(e)));
  });
  expect(answer).toContain('413');
  expect((await fetch(`${API}/health`)).ok).toBe(true);
});

test("strangers can't cancel a sign-in code or grind through reset codes", async () => {
  const email = 'target@x.test', k = key();
  await signUp(email, k);
  const mine = await code(email, () => call('/auth/login', { email, authKey: k }));
  expect(mine).toMatch(/^\d{6}$/);
  expect(await code(email, () => call('/auth/start', { email }))).toMatch(/^\d{8}$/);
  expect((await call('/auth/login', { email, authKey: k, code: mine })).data.token).toBeTruthy();
  // A sign-in code must not set a password, and a reset code must not sign in.
  const again = await code(email, () => call('/auth/login', { email, authKey: k }));
  expect((await call('/auth/complete', { email, code: again, authKey: key() })).status).toBe(400);

  let guesses = 0;
  for (let round = 0; round < 40; round++) {
    const start = await call('/auth/start', { email });
    for (let i = 0; i < 6; i++) if ((await call('/auth/complete', { email, code: '00000000', authKey: key() })).status === 400) guesses++;
    if (start.status === 429) break;
  }
  expect(guesses).toBeLessThanOrEqual(40); // an hour's worth, out of 100 million
  // Meanwhile the owner still gets in.
  const good = await code(email, () => call('/auth/login', { email, authKey: k }));
  expect((await call('/auth/login', { email, authKey: k, code: good })).data.token).toBeTruthy();
});

test('password guessing hits a wall, and a used code is dead', async () => {
  const email = 'brute@x.test', k = key();
  const c = await code(email, () => call('/auth/start', { email }));
  expect((await call('/auth/complete', { email, code: c, authKey: k })).status).toBe(200);
  expect((await call('/auth/complete', { email, code: c, authKey: key() })).status).toBe(400);
  const seen = await Promise.all(Array.from({ length: 90 }, () => call('/auth/login', { email, authKey: key() })));
  expect(seen.filter((r) => r.status === 401).length).toBeLessThanOrEqual(60);
  expect(seen.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(30);
});

test('parallel guesses cannot share a try', async () => {
  const email = 'race@x.test';
  const real = await code(email, () => call('/auth/start', { email }));
  await Promise.all(Array.from({ length: 12 }, (_, i) => call('/auth/complete', { email, code: String(10000000 + i), authKey: key() })));
  expect((await call('/auth/complete', { email, code: real, authKey: key() })).status).toBe(400);
});

test('one device cannot pile up connections', async () => {
  const t = await signUp('sockets@x.test', key());
  const open = await Promise.all(Array.from({ length: 35 }, () => new Promise<WebSocket>((ok) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, ['ontime', `t.${t}`]); w.onopen = () => ok(w); w.onerror = () => ok(w); })));
  await wait(1500);
  expect(open.filter((w) => w.readyState === 1).length).toBeLessThanOrEqual(21);
  for (const w of open) w.close();
});

test('a reset signs out every device and kills old tokens', async () => {
  const email = 'reset@x.test', t = await signUp(email, key());
  const c = await code(email, () => call('/auth/start', { email }));
  expect((await call('/auth/complete', { email, code: c, authKey: key() })).status).toBe(200);
  expect((await call('/sync', { since: 0, ops: [] }, t)).status).toBe(401);
});
