/** Runs the real backend locally and drives it as two devices would. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const PORT = 8799, API = `http://127.0.0.1:${PORT}/api`, ORIGIN = 'https://me.github.io';
let server: ChildProcess, log = '';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => T | Promise<T>, ms = 5000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error('timed out'); await wait(50); }
}
async function call(path: string, body?: unknown, token?: string, origin = ORIGIN) {
  const res = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'), data: (await res.json().catch(() => null)) as any };
}
const mails = () => [...log.matchAll(/MAIL (\{.*\})/g)].map((m) => JSON.parse(m[1]) as { to: string; subject: string; text: string });
const op = (key: string, patch: unknown) => ({ id: 'op' + randomBytes(8).toString('hex'), kind: 'task', key, patch });
const key = () => randomBytes(32).toString('base64url');
const lastCode = (to: string) => mails().filter((m) => m.to === to && /is your OnTime code/.test(m.subject)).at(-1)!.subject.split(' ')[0];

async function signUp(email: string, authKey: string) {
  const n = mails().length;
  expect((await call('/auth/start', { email })).status).toBe(200);
  await until(() => mails().length > n);
  const r = await call('/auth/complete', { email, code: lastCode(email), authKey, tz: 'UTC', label: 'Phone' });
  expect(r.status).toBe(200);
  return r.data.token as string;
}
async function signIn(email: string, authKey: string) {
  const n = mails().length;
  expect((await call('/auth/login', { email, authKey })).data).toEqual({ needCode: true });
  await until(() => mails().length > n);
  return (await call('/auth/login', { email, authKey, code: lastCode(email), label: 'Mac' })).data.token as string;
}
function live(token: string) {
  const got: any[] = [];
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, ['ontime', `t.${token}`]);
  const state = { got, ws, closed: 0 };
  ws.onmessage = (e) => got.push(e.data === 'pong' ? 'pong' : JSON.parse(e.data));
  ws.onclose = (e) => { state.closed = e.code; };
  return until(() => ws.readyState === 1).then(() => state);
}

beforeAll(async () => {
  server = spawn('npx', ['wrangler', 'dev', '--config', 'worker/wrangler.jsonc', '--port', String(PORT), '--ip', '127.0.0.1',
    '--persist-to', mkdtempSync(join(tmpdir(), 'ontime-')), '--show-interactive-dev-session=false',
    '--var', `ALLOWED_ORIGINS:${ORIGIN}`, '--var', 'ALLOWED_EMAILS:ann@x.test,bob@x.test,cat@x.test,dee@x.test,eve@x.test,fay@x.test', '--var', 'EMAIL_PROVIDER:log', '--var', 'APP_URL:https://me.github.io/ontime/app/'],
    { detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  server.stdout!.on('data', (d) => (log += d));
  server.stderr!.on('data', (d) => (log += d));
  await until(() => fetch(`${API}/health`).then((r) => r.ok, () => false), 80_000).catch(() => { throw new Error(log); });
});
afterAll(() => { try { process.kill(-server.pid!); } catch { /* gone */ } });

test('sign-up, two-step sign-in and live sync between two devices', async () => {
  const k = key();
  const phone = await signUp('ann@x.test', k);
  const mac = await signIn('ANN@x.test'.toLowerCase(), k);
  const socket = await live(mac);
  socket.ws.send('ping');
  await until(() => socket.got.includes('pong'));

  const first = (await call('/sync', { since: 0, ops: [] }, mac)).data;
  expect(first.full).toBe(true);
  const started = Date.now();
  const o = op('task-aaaa', { title: 'Book dentist', day: '2027-01-04' });
  await call('/sync', { since: 0, ops: [o] }, phone);
  await until(() => socket.got.find((m) => m.t === 'changed'));
  console.log(`change reached the second device in ${Date.now() - started} ms`);
  const seen = (await call('/sync', { since: first.rev, ops: [] }, mac)).data;
  expect(seen.full).toBe(false);
  expect(seen.tasks.map((t: any) => t.title)).toEqual(['Book dentist']);

  // A test notification reaches every device, not just the one that asked.
  expect((await call('/test', { channel: 'push' }, phone)).status).toBe(200);
  await until(() => socket.got.find((m) => m.t === 'notice'));
  expect((await call('/sync', { since: 0, ops: [], noticesAfter: first.lastNotice }, mac)).data.notices).toMatchObject([{ title: 'Notifications are working', taskId: '' }]);

  // Edits to different fields from two devices both survive; a resent change is applied once.
  await call('/sync', { since: 0, ops: [op('task-aaaa', { notes: 'bring card', color: 6, mins: 90, place: 'Main St', people: 'Jo', link: 'zoom.us/j/1' })] }, phone);
  await call('/sync', { since: 0, ops: [op('task-aaaa', { title: 'Book dentist for Sam' })] }, mac);
  const merged = (await call('/sync', { since: 0, ops: [o] }, phone)).data.tasks[0];
  expect(merged).toMatchObject({ title: 'Book dentist for Sam', notes: 'bring card', color: 6, mins: 90, place: 'Main St', people: 'Jo', link: 'zoom.us/j/1' });

  // Deletes reach the other device, and a late edit doesn't resurrect the task.
  const { rev } = (await call('/sync', { since: 0, ops: [op('task-aaaa', null)] }, phone)).data;
  expect((await call('/sync', { since: rev - 1, ops: [op('task-aaaa', { notes: 'late' })] }, mac)).data.gone).toEqual(['task-aaaa']);

  // Signing one device out cuts its live connection at once.
  const list = (await call('/account', undefined, phone)).data.sessions;
  expect(list).toHaveLength(2);
  await call('/sessions/end', { id: list.find((s: any) => !s.current).id }, phone);
  await until(() => socket.closed === 4001);
  expect((await call('/sync', { since: 0, ops: [] }, mac)).status).toBe(401);
});

test('strangers get nowhere', async () => {
  const before = mails().length;
  expect((await call('/auth/start', { email: 'eve@evil.test' })).status).toBe(200);
  await wait(500);
  expect(mails().length).toBe(before);
  expect((await call('/auth/login', { email: 'eve@evil.test', authKey: key() })).status).toBe(401);
  expect((await call('/sync', { since: 0, ops: [] })).status).toBe(401);
  expect((await call('/sync', { since: 0, ops: [] }, 'a'.repeat(64) + '.' + 'b'.repeat(43))).status).toBe(401);
  expect((await call('/health', undefined, undefined, 'https://evil.test')).status).toBe(403);
  expect((await call('/health')).cors).toBe(ORIGIN);

  const k = key(), bob = await signUp('bob@x.test', k);
  await call('/sync', { since: 0, ops: [op('task-bobs', { title: 'private' })] }, bob);
  // Bob's secret doesn't open another account, even with that account's id.
  const other = await signUp('dee@x.test', key());
  expect((await call('/sync', { since: 0, ops: [] }, other.split('.')[0] + '.' + bob.split('.')[1])).status).toBe(401);
  expect((await call('/sync', { since: 0, ops: [] }, other)).data.tasks).toEqual([]);
  expect((await call('/push', { endpoint: 'https://internal.test/x', p256dh: 'x', auth: 'y' }, bob)).status).toBe(400);
  expect((await call('/account/delete', { authKey: key() }, bob)).status).toBe(403);
  expect((await call('/account/delete', { authKey: k }, bob)).status).toBe(200);
  expect((await call('/sync', { since: 0, ops: [] }, bob)).status).toBe(401);
});

test('reminders fire on time by email and to open apps, and codes cannot be guessed', async () => {
  await wait(61_000); // let the per-minute sign-in limit reset
  const cat = await signUp('cat@x.test', key());
  const socket = await live(cat);
  const { lastNotice } = (await call('/sync', { since: 0, ops: [] }, cat)).data;
  const at = new Date(Math.ceil((Date.now() + 5000) / 60000) * 60000);
  const day = at.toISOString().slice(0, 10), time = at.toISOString().slice(11, 16), start = new Date(at.getTime() + 5 * 60000).toISOString().slice(11, 16);
  await call('/sync', { since: 0, ops: [
    op('task-rent', { title: 'Pay rent', due: day, dueTime: start, remind: [5] }),
    op('task-done', { title: 'Already done', due: day, dueTime: time, remind: [0], done: true }),
    { id: 'op-settings', kind: 'settings', patch: { digest: true, digestTime: time } },
  ] }, cat);
  await until(() => mails().find((m) => m.subject.startsWith('Reminder: Pay rent')), 75_000);
  console.log(`reminder email sent ${Date.now() - at.getTime()} ms after it was due`);
  await until(() => mails().find((m) => /^Your \w+day: 1 task$/.test(m.subject)));
  await until(() => socket.got.find((m) => m.t === 'notice'));
  const { notices } = (await call('/sync', { since: 0, ops: [], noticesAfter: lastNotice }, cat)).data;
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({ title: 'Pay rent', taskId: 'task-rent' });
  await wait(3000);
  expect(mails().filter((m) => m.to === 'cat@x.test' && !/code/.test(m.subject))).toHaveLength(2);

  // Two devices tick different days of one habit at once; both survive.
  const hop = (patch: unknown) => ({ id: 'op' + randomBytes(8).toString('hex'), kind: 'habit', key: 'habit-read', patch });
  await call('/sync', { since: 0, ops: [hop({ name: 'Read', goal: 7, created: 1 })] }, cat);
  await Promise.all([call('/sync', { since: 0, ops: [hop({ mark: { '2026-12-30': true } })] }, cat), call('/sync', { since: 0, ops: [hop({ mark: { '2026-12-31': true, '2026-12-01': false } })] }, cat)]);
  expect((await call('/sync', { since: 0, ops: [] }, cat)).data.habits[0]).toMatchObject({ name: 'Read', log: { '2026-12-30': 1, '2026-12-31': 1 } });
  expect((await call('/sync', { since: 0, ops: [hop({ mark: { nope: true } })] }, cat)).data.rejected).toHaveLength(1);

  // Notes sync field by field, and an edit can't bring back a deleted one.
  const nop = (patch: unknown) => ({ id: 'op' + randomBytes(8).toString('hex'), kind: 'note', key: 'note-trip', patch });
  await call('/sync', { since: 0, ops: [nop({ title: 'Trip', created: 5, updated: 5 })] }, cat);
  const noted = (await call('/sync', { since: 0, ops: [nop({ body: 'Pack a hat', updated: 6 }), nop({ body: 'x'.repeat(20001) })] }, cat)).data;
  expect(noted.notes).toEqual([{ id: 'note-trip', title: 'Trip', body: 'Pack a hat', project: '', pinned: false, created: 5, updated: 6 }]);
  expect(noted.rejected).toHaveLength(1);
  const gone = (await call('/sync', { since: noted.rev, ops: [nop(null), nop({ body: 'late' })] }, cat)).data;
  expect(gone.gone).toEqual(['note-trip']);

  // Deleting a project keeps what was in it.
  const pop = (patch: unknown) => ({ id: 'op' + randomBytes(8).toString('hex'), kind: 'project', key: 'proj-one', patch });
  await call('/sync', { since: 0, ops: [pop({ title: 'Launch', created: 3, updated: 3, links: [{ name: 'Docs', url: 'a.test' }] }), op('task-rent', { project: 'proj-one' }), pop({ status: 9 })] }, cat);
  const projected = (await call('/sync', { since: 0, ops: [] }, cat)).data;
  expect(projected.projects).toEqual([{ id: 'proj-one', title: 'Launch', about: '', color: 1, status: 0, due: '', links: [{ name: 'Docs', url: 'a.test' }], created: 3, updated: 3 }]);
  const after = (await call('/sync', { since: projected.rev, ops: [pop(null)] }, cat)).data;
  expect(after).toMatchObject({ gone: ['proj-one'], projects: [], tasks: [] });

  // Maps sync card by card.
  const mop = (patch: unknown) => ({ id: 'op' + randomBytes(8).toString('hex'), kind: 'map', key: 'map-plan', patch });
  await call('/sync', { since: 0, ops: [mop({ title: 'Plan', created: 7, updated: 7, nodes: { card01: { x: 0, y: 0, text: 'A' }, card02: { x: 200, y: 0, text: 'B' } }, links: { link01: { a: 'card01', b: 'card02', text: 'leads to' } } })] }, cat);
  await Promise.all([call('/sync', { since: 0, ops: [mop({ nodes: { card01: { done: true } } })] }, cat), call('/sync', { since: 0, ops: [mop({ nodes: { card01: { x: 40 } } })] }, cat)]);
  const mapped = (await call('/sync', { since: 0, ops: [] }, cat)).data;
  expect(mapped.maps[0]).toMatchObject({ title: 'Plan', nodes: { card01: { x: 40, done: true, text: 'A' } }, links: { link01: { text: 'leads to' } } });
  expect((await call('/sync', { since: mapped.rev, ops: [mop(null)] }, cat)).data).toMatchObject({ gone: ['map-plan'], maps: [] });

  // Installed apps from before the focus timer was removed still get the fields they expect, and can't start one.
  const old = (await call('/sync', { since: 0, ops: [{ id: 'op' + randomBytes(8).toString('hex'), kind: 'settings', patch: { timer: { end: Date.now() + 500, mins: 25, rest: false, task: '', left: 0 }, weekStart: 0 } }] }, cat)).data;
  expect(old.rejected).toEqual([]);
  expect(old.settings).toMatchObject({ timer: null, focus: {}, weekStart: 0 });

  // The calendar link works without signing in, and dies when it's turned off.
  const { key: feed } = (await call('/feed', { on: true }, cat)).data;
  const ics = await fetch(`${API}/calendar/${feed}.ics`);
  expect(ics.headers.get('content-type')).toContain('text/calendar');
  expect(await ics.text()).toContain('SUMMARY:Due: Pay rent');
  expect((await fetch(`${API}/calendar/${feed.slice(0, -4)}AAAA.ics`)).status).toBe(404);
  expect((await fetch(`${API}/sync`, { method: 'POST', body: '{}', headers: { Authorization: `Bearer ${feed}` } })).status).toBe(401);
  await call('/feed', { on: false }, cat);
  expect((await fetch(`${API}/calendar/${feed}.ics`)).status).toBe(404);

  await call('/auth/start', { email: 'cat@x.test' });
  await wait(300);
  const real = lastCode('cat@x.test'), bad = real === '00000000' ? '11111111' : '00000000';
  for (let i = 0; i < 5; i++) expect((await call('/auth/complete', { email: 'cat@x.test', code: bad, authKey: key() })).status).toBe(400);
  expect((await call('/auth/complete', { email: 'cat@x.test', code: real, authKey: key() })).status).toBe(400);
});

test('files arrive in pieces, whole or not at all, and only for their owner', async () => {
  const ann = await signUp('eve@x.test', key()), bob = await signUp('fay@x.test', key());
  const MB = 1 << 20, bytes = randomBytes(MB + 12345), id = 'file-one', phone = await live(ann);
  const raw = (path: string, token: string, body?: Uint8Array<ArrayBuffer>) => fetch(API + path, { method: body ? 'POST' : 'GET', headers: { Origin: ORIGIN, Authorization: `Bearer ${token}` }, body });
  const start = (over: object, token = ann) => call('/files', { id, name: 'Plan.pdf', size: bytes.length, project: '', ...over }, token);
  const files = async (token = ann) => (await call('/sync', { since: 0, ops: [] }, token)).data.files;
  for (const bad of [{ id: '../x' }, { name: ' ' }, { size: 0 }, { size: 1.5 }, { size: 'x' }, { project: 7 }]) expect((await start(bad)).status).toBe(400);
  expect((await start({ size: 26 * MB })).status).toBe(413);
  expect((await start({})).status).toBe(200);
  expect((await start({})).status).toBe(409);
  const a = new Uint8Array(bytes.subarray(0, MB)), b = new Uint8Array(bytes.subarray(MB));
  // Wrong sizes, made-up pieces and other people's files are refused.
  expect((await raw(`/files/${id}/0`, ann, b)).status).toBe(400);
  expect((await raw(`/files/${id}/2`, ann, b)).status).toBe(400);
  expect((await raw(`/files/${id}/0`, bob, a)).status).toBe(404);
  expect((await raw(`/files/${id}/0`, 'nope', a)).status).toBe(401);
  // Half a file stays out of sight, also when someone tries to rename it into view.
  expect(await (await raw(`/files/${id}/1`, ann, b)).json()).toEqual({ ready: false });
  const fop = (patch: unknown) => ({ id: 'op' + randomBytes(8).toString('hex'), kind: 'file', key: id, patch });
  await call('/sync', { since: 0, ops: [fop({ name: 'Early.pdf' })] }, ann);
  expect(await files()).toEqual([]);
  expect((await raw(`/files/${id}/1`, ann)).status).toBe(404);
  const n = phone.got.length;
  expect(await (await raw(`/files/${id}/0`, ann, a)).json()).toEqual({ ready: true });
  await until(() => phone.got.length > n);
  expect((await files())[0]).toMatchObject({ id, name: 'Plan.pdf', size: bytes.length, project: '' });
  const back = [await raw(`/files/${id}/0`, ann), await raw(`/files/${id}/1`, ann)];
  expect(back[0].headers.get('content-disposition')).toBe('attachment');
  expect(back[0].headers.get('x-content-type-options')).toBe('nosniff');
  expect(Buffer.concat(await Promise.all(back.map(async (r) => Buffer.from(await r.arrayBuffer())))).equals(bytes)).toBe(true);
  expect((await raw(`/files/${id}/0`, bob)).status).toBe(404);
  expect(await files(bob)).toEqual([]);
  // A finished file can't be swapped, and its size can't be edited.
  await raw(`/files/${id}/1`, ann, new Uint8Array(b.length));
  expect(Buffer.from(await (await raw(`/files/${id}/1`, ann)).arrayBuffer()).equals(Buffer.from(b))).toBe(true);
  const edits = (await call('/sync', { since: 0, ops: [fop({ name: 'Final.pdf', project: 'proj-aaa' }), fop({ size: 1 }), fop({ name: '' }), { ...fop({ name: 'Ghost' }), key: 'file-none' }] }, ann)).data;
  expect(edits.rejected).toHaveLength(1);
  expect(edits.files).toHaveLength(1);
  expect(edits.files[0]).toMatchObject({ name: 'Final.pdf', project: 'proj-aaa', size: bytes.length });
  expect((await call('/sync', { since: edits.rev, ops: [fop(null)] }, ann)).data).toMatchObject({ gone: [id], files: [] });
  expect((await raw(`/files/${id}/0`, ann)).status).toBe(404);
  phone.ws.close();
});

