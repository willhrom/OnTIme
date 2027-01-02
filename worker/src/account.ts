import { DurableObject } from 'cloudflare:workers';
import { FILES_TOTAL, FILE_MAX, FILE_PART, DEFAULT_SETTINGS, EMPTY_TASK, mergeHabit, mergeMap, mergeNote, mergeProject, webLink } from '../../shared/types.ts';
import type { Notice, Settings, SessionInfo, SyncResponse, Task, StoredFile } from '../../shared/types.ts';
import { addDays, anchor, localDate, localTime, validTz, weekday, zoned, startsWhenDue } from '../../shared/time.ts';
import { digits, randomToken, same, sha256, unb64u } from './crypto.ts';
import type { Env } from './env.ts';
import { calendar } from './calendar.ts';
import { codeMail, digestMail, reminderMail, sendMail } from './mail.ts';
import type { Mail, MailLine } from './mail.ts';
import { isPushService, sendPush } from './push.ts';
import { isAuthKey, readOp, isId } from './validate.ts';

/** Where each kind is kept, and how many an account can have. */
const KINDS = { habit: { table: 'habits', most: 50 }, note: { table: 'notes', most: 300 }, map: { table: 'maps', most: 50 }, project: { table: 'projects', most: 100 }, file: { table: 'files', most: 500 } } as const;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SESSION_LIFE = 90 * DAY;
const MAX_TASKS = 20_000;

class Refuse extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
type Row = Record<string, SqlStorageValue>;

/**
 * One instance per email address. It holds that person's sign-in, tasks, devices and
 * reminder clock in its own SQLite store, so accounts can never read each other's data.
 */
export class Account extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.schema();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private schema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT);
      CREATE INDEX IF NOT EXISTS tasks_rev ON tasks (rev);
      CREATE TABLE IF NOT EXISTS habits (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT);
      CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT);
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT);
      CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT);
      CREATE TABLE IF NOT EXISTS parts (file TEXT NOT NULL, n INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (file, n));
      CREATE TABLE IF NOT EXISTS maps (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT);
      CREATE TABLE IF NOT EXISTS ops (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, hash TEXT NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS push (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, session TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS reminders (task TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (task, at));
      CREATE INDEX IF NOT EXISTS reminders_at ON reminders (at);
      CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, task TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, mail TEXT NOT NULL, tries INTEGER NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (kind TEXT NOT NULL, ip TEXT NOT NULL, at INTEGER NOT NULL);
    `);
  }

  // ---- small storage helpers ----
  private rows<T = Row>(q: string, ...a: SqlStorageValue[]) { return this.sql.exec(q, ...a).toArray() as T[]; }
  private meta<T>(k: string): T | null {
    const r = this.rows<{ v: string }>('SELECT v FROM meta WHERE k = ?', k)[0];
    return r ? (JSON.parse(r.v) as T) : null;
  }
  private setMeta(k: string, v: unknown) {
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v));
  }
  private dropMeta(k: string) { this.sql.exec('DELETE FROM meta WHERE k = ?', k); }
  private settings(): Settings { return { ...DEFAULT_SETTINGS, ...this.meta<Partial<Settings>>('settings') }; }
  private rev() { return this.meta<number>('rev') ?? 0; }
  private task(id: string): Task | null {
    const r = this.rows<{ data: string | null }>('SELECT data FROM tasks WHERE id = ?', id)[0];
    return r?.data ? (JSON.parse(r.data) as Task) : null;
  }
  private allTasks(): Task[] {
    return this.rows<{ data: string }>('SELECT data FROM tasks WHERE data IS NOT NULL').map((r) => JSON.parse(r.data));
  }

  // ---- requests ----
  async fetch(req: Request): Promise<Response> {
    try {
      const path = new URL(req.url).pathname;
      const read = async () => {
        const b = await req.json();
        if (typeof b !== 'object' || !b || Array.isArray(b)) throw new Refuse(400, 'Bad request');
        return b as Record<string, unknown>;
      };
      const ip = req.headers.get('X-Client-IP') || 'unknown';
      if (path.startsWith('/auth/')) {
        const body = await read();
        if (path === '/auth/start') return await this.start(String(body.email), ip);
        if (path === '/auth/complete') return await this.complete(body, ip);
        if (path === '/auth/login') return await this.login(body, ip);
        throw new Refuse(404, 'Not found');
      }
      if (path === '/calendar') return this.calendar(req.headers.get('X-Session-Secret') || '');
      const sid = await this.session(req.headers.get('X-Session-Secret') || '');
      if (path === '/live') return this.live(req, sid);
      const piece = /^\/files\/([^/]+)\/(\d+)$/.exec(path);
      if (piece) return req.method === 'POST' ? json(this.putPart(piece[1], +piece[2], await req.arrayBuffer())) : this.getPart(piece[1], +piece[2]);
      const body = req.method === 'POST' ? await read() : {};
      switch (`${req.method} ${path}`) {
        case 'POST /sync': return json(await this.sync(body));
        case 'POST /files': return json(this.startFile(body));
        case 'GET /account': return json({ email: this.meta('email'), sessions: this.sessions(sid) });
        case 'POST /logout': this.endSession(sid); return json({ ok: true });
        case 'POST /sessions/end': this.endSession(String(body.id)); return json({ sessions: this.sessions(sid) });
        case 'POST /password': return await this.changePassword(body, sid, ip);
        case 'POST /account/delete': return await this.deleteAccount(body, ip);
        case 'POST /push': return this.addPush(body, sid);
        case 'POST /push/remove': this.sql.exec('DELETE FROM push WHERE endpoint = ? AND session = ?', String(body.endpoint), sid); return json({ ok: true });
        case 'GET /feed': return json({ key: this.meta<string>('feed') });
        case 'POST /feed': return json({ key: this.setFeed(body.on === true) });
        case 'POST /test': return await this.test(body, sid);
      }
      throw new Refuse(404, 'Not found');
    } catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      if (e instanceof SyntaxError) return json({ error: 'Bad request' }, 400);
      console.error('request failed', e instanceof Error ? e.stack : e);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  }

  // ---- sign-in ----
  /** Counts tries per address and overall, so guessing is hopeless without locking out signed-in devices. */
  private limit(kind: string, ip: string, perIp: number, total: number, window: number) {
    const since = Date.now() - window;
    this.sql.exec('DELETE FROM attempts WHERE at < ?', Date.now() - DAY);
    const [{ mine, everyone }] = this.rows<{ mine: number; everyone: number }>(
      'SELECT COALESCE(SUM(ip = ?), 0) AS mine, COUNT(*) AS everyone FROM attempts WHERE kind = ? AND at > ?', ip, kind, since);
    if (mine >= perIp || everyone >= total) throw new Refuse(429, 'Too many tries. Wait a while, then try again.');
    this.sql.exec('INSERT INTO attempts (kind, ip, at) VALUES (?, ?, ?)', kind, ip, Date.now());
  }

  private async sendCode(why: 'password' | 'signin', email: string, ip: string) {
    // Anyone can ask for a reset, so that code is longer, has a daily cap, and is kept apart from sign-in codes.
    this.limit(`send-${why}`, ip, 5, 12, HOUR);
    if (why === 'password') this.limit('send-day', 'any', 25, 25, DAY);
    const code = digits(why === 'password' ? 8 : 6), salt = randomToken(12);
    this.setMeta(`code-${why}`, { salt, hash: await sha256(salt + code), until: Date.now() + 10 * MIN, tries: 0 });
    try {
      await sendMail(this.env, email, codeMail(code, why, this.env.APP_URL || ''));
    } catch (e) {
      console.error('code email failed', String(e));
      throw new Refuse(502, "The code couldn't be emailed. Check the email settings on the server.");
    }
  }

  private async checkCode(why: 'password' | 'signin', given: unknown) {
    const c = this.meta<{ salt: string; hash: string; until: number; tries: number }>(`code-${why}`);
    const wrong = new Refuse(400, "That code isn't right or has expired. Check it, or send a new one.");
    if (!c || c.until < Date.now() || typeof given !== 'string' || !/^\d{6,8}$/.test(given)) throw wrong;
    // Count the try before the slow part, so parallel guesses can't share one.
    if (c.tries >= 5) { this.dropMeta(`code-${why}`); throw wrong; }
    this.setMeta(`code-${why}`, { ...c, tries: c.tries + 1 });
    if (!same(await sha256(c.salt + given), c.hash)) throw wrong;
    this.dropMeta(`code-${why}`);
  }

  private async start(email: string, ip: string) {
    await this.sendCode('password', email, ip);
    return json({ ok: true });
  }

  /** Sets the password for whoever controls the inbox: used for new accounts and for resets. */
  private async complete(b: Record<string, unknown>, ip: string) {
    if (!isAuthKey(b.authKey)) throw new Refuse(400, 'Bad request');
    this.limit('code', ip, 15, 40, HOUR);
    await this.checkCode('password', b.code);
    const fresh = !this.meta('password');
    await this.storePassword(b.authKey);
    if (fresh) {
      this.setMeta('email', String(b.email));
      this.setMeta('settings', { ...DEFAULT_SETTINGS, tz: typeof b.tz === 'string' && validTz(b.tz) ? b.tz : 'UTC' });
      this.setMeta('rev', 1);
    } else {
      for (const s of this.rows<{ id: string }>('SELECT id FROM sessions')) this.endSession(s.id);
    }
    return json({ token: await this.newSession(b.label), fresh });
  }

  private async storePassword(authKey: string) {
    const salt = randomToken(16);
    // The browser has already run 600,000 rounds of PBKDF2, so authKey is what gets protected here.
    this.setMeta('password', { salt, hash: await sha256(salt + authKey) });
  }
  private async passwordOk(authKey: unknown) {
    const p = this.meta<{ salt: string; hash: string }>('password');
    const hash = await sha256((p?.salt ?? 'none') + String(authKey));
    return !!p && isAuthKey(authKey) && same(hash, p.hash);
  }

  private async login(b: Record<string, unknown>, ip: string) {
    this.limit('login', ip, 10, 60, 15 * MIN);
    if (!(await this.passwordOk(b.authKey))) throw new Refuse(401, "That email and password don't match an account.");
    if (this.settings().twoStep) {
      if (b.code === undefined) {
        await this.sendCode('signin', this.meta<string>('email')!, ip);
        return json({ needCode: true });
      }
      await this.checkCode('signin', b.code);
    }
    this.sql.exec("DELETE FROM attempts WHERE kind = 'login' AND ip = ?", ip);
    return json({ token: await this.newSession(b.label) });
  }

  private async newSession(label: unknown) {
    const secret = randomToken(32), now = Date.now();
    const hash = await sha256(secret);
    const name = typeof label === 'string' && label.trim() ? label.trim().slice(0, 60) : 'Unknown device';
    this.sql.exec('INSERT INTO sessions (id, hash, label, created, seen) VALUES (?, ?, ?, ?, ?)', randomToken(9), hash, name, now, now);
    return `${this.ctx.id.toString()}.${secret}`;
  }

  private async session(secret: string): Promise<string> {
    const s = this.rows<{ id: string; seen: number }>('SELECT id, seen FROM sessions WHERE hash = ?', await sha256(secret))[0];
    if (!s) throw new Refuse(401, 'Signed out');
    const now = Date.now();
    if (now - s.seen > SESSION_LIFE) { this.endSession(s.id); throw new Refuse(401, 'Signed out'); }
    if (now - s.seen > HOUR) this.sql.exec('UPDATE sessions SET seen = ? WHERE id = ?', now, s.id);
    return s.id;
  }

  private sessions(current: string): SessionInfo[] {
    return this.rows(`SELECT id, label, created, seen, EXISTS (SELECT 1 FROM push WHERE session = sessions.id) AS push
      FROM sessions WHERE seen > ? ORDER BY seen DESC`, Date.now() - SESSION_LIFE)
      .map((s) => ({ id: s.id as string, label: s.label as string, created: s.created as number, seen: s.seen as number, push: !!s.push, current: s.id === current }));
  }

  private endSession(id: string) {
    this.sql.exec('DELETE FROM sessions WHERE id = ?', id);
    this.sql.exec('DELETE FROM push WHERE session = ?', id);
    for (const ws of this.ctx.getWebSockets(id)) ws.close(4001, 'signed out');
  }

  private async changePassword(b: Record<string, unknown>, sid: string, ip: string) {
    this.limit('login', ip, 10, 60, 15 * MIN);
    if (!(await this.passwordOk(b.authKey))) throw new Refuse(403, "Your current password isn't right.");
    if (!isAuthKey(b.newAuthKey)) throw new Refuse(400, 'Bad request');
    await this.storePassword(b.newAuthKey);
    for (const s of this.rows<{ id: string }>('SELECT id FROM sessions')) if (s.id !== sid) this.endSession(s.id);
    return json({ sessions: this.sessions(sid) });
  }

  private async deleteAccount(b: Record<string, unknown>, ip: string) {
    this.limit('login', ip, 10, 60, 15 * MIN);
    if (!(await this.passwordOk(b.authKey))) throw new Refuse(403, "Your password isn't right.");
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, 'signed out');
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.schema();
    return json({ ok: true });
  }

  // ---- live connection ----
  private live(req: Request, sid: string) {
    if (req.headers.get('Upgrade') !== 'websocket') throw new Refuse(426, 'Expected a WebSocket');
    const mine = this.ctx.getWebSockets(sid).filter((w) => w.readyState === WebSocket.OPEN);
    for (const old of mine.slice(0, Math.max(0, mine.length - 19))) old.close(4000, 'too many connections');
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [sid]);
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'ontime' } });
  }
  webSocketMessage() { /* clients only listen; pings are answered without waking this object */ }
  webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ }
  }
  private broadcast(msg: object) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) try { ws.send(text); } catch { /* closing */ }
  }

  // ---- sync ----
  private async sync(b: Record<string, unknown>): Promise<SyncResponse> {
    const rawOps = Array.isArray(b.ops) ? b.ops : [];
    if (rawOps.length > 200) throw new Refuse(413, 'Too many changes at once');
    const now = Date.now();
    const rejected: string[] = [];
    let changed = false, reschedule = false;

    this.ctx.storage.transactionSync(() => {
      let rev = this.rev();
      const before = rev;
      // Once, after the rule for what reminders count from changed: work them all out again.
      if (!this.meta('remindRule')) { const s = this.settings(); for (const t of this.allTasks()) this.schedule(t, s, now); this.setMeta('remindRule', 2); reschedule = true; }
      for (const raw of rawOps) {
        const op = readOp(raw);
        if (!op) { rejected.push(String((raw as { id?: unknown } | null)?.id ?? '')); continue; }
        if (this.rows('SELECT 1 FROM ops WHERE id = ?', op.id).length) continue; // a resend
        this.sql.exec('INSERT INTO ops (id, at) VALUES (?, ?)', op.id, now);
        if (op.kind === 'settings') {
          const old = this.settings(), next = { ...old, ...op.patch };
          this.setMeta('settings', next);
          this.setMeta('settingsRev', ++rev);
          if (old.tz !== next.tz || old.morning !== next.morning) for (const t of this.allTasks()) this.schedule(t, next, now);
          reschedule = true;
          continue;
        }
        if (op.kind !== 'task') {
          const { table, most } = KINDS[op.kind];
          const row = this.rows<{ rev: number; data: string | null }>(`SELECT rev, data FROM ${table} WHERE id = ?`, op.key)[0];
          const had = row?.data ? JSON.parse(row.data) : undefined;
          if (op.kind === 'file' && op.patch === null) this.sql.exec('DELETE FROM parts WHERE file = ?', op.key);
          if (op.patch === null) { if (had) this.sql.exec(`UPDATE ${table} SET data = NULL, rev = ? WHERE id = ?`, ++rev, op.key); continue; }
          if (op.kind === 'file' && !row?.rev) continue; // still arriving
          if (!had && !('created' in op.patch && op.patch.created)) continue; // an edit to something another device deleted
          if (!had && this.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE data IS NOT NULL`)[0].n >= most) { rejected.push(op.id); continue; }
          const next = op.kind === 'habit' ? mergeHabit(op.key, had, op.patch) : op.kind === 'map' ? mergeMap(op.key, had, op.patch) : op.kind === 'project' ? mergeProject(op.key, had, op.patch) : op.kind === 'file' ? { ...had, ...op.patch } : mergeNote(op.key, had, op.patch);
          this.sql.exec(`INSERT INTO ${table} (id, rev, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, data = excluded.data`, op.key, ++rev, JSON.stringify(next));
          continue;
        }
        const old = this.task(op.key);
        if (op.patch === null) {
          if (!old) continue;
          this.sql.exec('UPDATE tasks SET data = NULL, rev = ? WHERE id = ?', ++rev, op.key);
          this.sql.exec('DELETE FROM reminders WHERE task = ?', op.key);
        } else {
          // An edit to a task another device deleted has no title; let the delete stand.
          if (!old && !op.patch.title) continue;
          if (!old && this.rows<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE data IS NOT NULL')[0].n >= MAX_TASKS) { rejected.push(op.id); continue; }
          const next: Task = { ...EMPTY_TASK, created: now, ...old, ...op.patch, id: op.key };
          this.sql.exec('INSERT INTO tasks (id, rev, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, data = excluded.data', op.key, ++rev, JSON.stringify(next));
          this.schedule(next, this.settings(), now);
        }
        reschedule = true;
      }
      if (rev !== before) { this.setMeta('rev', rev); changed = true; }
      if (rawOps.length) this.sql.exec('DELETE FROM ops WHERE at < ?', now - 60 * DAY);
    });

    if (reschedule) await this.setNextAlarm();
    const rev = this.rev();
    if (changed) this.broadcast({ t: 'changed', rev });

    const since = Number.isInteger(b.since) ? (b.since as number) : 0;
    const full = since <= 0 || since > rev;
    const changedIn = (table: 'tasks' | 'habits' | 'notes' | 'maps' | 'projects' | 'files') => this.rows<{ id: string; data: string | null }>(
      `SELECT id, data FROM ${table} WHERE rev > ?${full ? ' AND data IS NOT NULL' : ''}`, full ? 0 : since);
    const rows = changedIn('tasks'), habits = changedIn('habits'), notes = changedIn('notes'), maps = changedIn('maps'), projects = changedIn('projects'), files = changedIn('files');
    const last = this.rows<{ id: number }>('SELECT COALESCE(MAX(id), 0) AS id FROM notices')[0].id;
    return {
      rev, full, rejected,
      tasks: rows.filter((r) => r.data).map((r) => JSON.parse(r.data!)),
      habits: habits.filter((r) => r.data).map((r) => JSON.parse(r.data!)),
      notes: notes.filter((r) => r.data).map((r) => JSON.parse(r.data!)),
      maps: maps.filter((r) => r.data).map((r) => JSON.parse(r.data!)),
      projects: projects.filter((r) => r.data).map((r) => JSON.parse(r.data!)),
      files: files.filter((r) => r.data).map((r) => JSON.parse(r.data!)),
      gone: [...rows, ...habits, ...notes, ...maps, ...projects, ...files].filter((r) => !r.data).map((r) => r.id),
      // The empty timer and focus are for installed apps older than 1.0.5, which still expect them.
      settings: full || (this.meta<number>('settingsRev') ?? 0) > since ? Object.assign(this.settings(), { timer: null, focus: {} }) : null,
      notices: Number.isInteger(b.noticesAfter) ? this.rows<Notice>('SELECT id, at, title, body, task AS taskId FROM notices WHERE id > ? AND at > ? ORDER BY id', b.noticesAfter as number, now - 12 * HOUR) : [],
      lastNotice: last,
    };
  }

  // ---- files ----
  /** Makes room for a file. It stays at rev 0, out of sight, until every piece is here. */
  private startFile(b: Record<string, unknown>) {
    const { id, name, size, project } = b, now = Date.now();
    if (!isId(id) || typeof name !== 'string' || !name.trim() || name.length > 200 || !Number.isInteger(size) || (size as number) < 1 || !(project === '' || isId(project))) throw new Refuse(400, 'Bad request');
    if ((size as number) > FILE_MAX) throw new Refuse(413, `Files can be up to ${FILE_MAX / FILE_PART} MB.`);
    this.ctx.storage.transactionSync(() => {
      // Uploads nobody finished in a day give their space back.
      for (const r of this.rows<{ id: string; data: string }>('SELECT id, data FROM files WHERE rev = 0')) if (JSON.parse(r.data).created < now - DAY) { this.sql.exec('DELETE FROM parts WHERE file = ?', r.id); this.sql.exec('DELETE FROM files WHERE id = ?', r.id); }
      if (this.rows('SELECT 1 FROM files WHERE id = ?', id).length) throw new Refuse(409, 'That file is already here.');
      const all = this.rows<{ data: string }>('SELECT data FROM files WHERE data IS NOT NULL').map((r) => JSON.parse(r.data) as StoredFile);
      if (all.length >= KINDS.file.most) throw new Refuse(413, `An account can hold ${KINDS.file.most} files. Delete some first.`);
      if (all.reduce((n, f) => n + f.size, size as number) > FILES_TOTAL) throw new Refuse(413, 'There is no room left for that file. Delete some first.');
      this.sql.exec('INSERT INTO files (id, rev, data) VALUES (?, 0, ?)', id, JSON.stringify({ id, name: name.trim(), size, project, created: now, updated: now }));
    });
    return { ok: true };
  }
  private putPart(id: string, n: number, bytes: ArrayBuffer) {
    const row = this.rows<{ rev: number; data: string | null }>('SELECT rev, data FROM files WHERE id = ?', id)[0];
    if (!row?.data) throw new Refuse(404, 'Not found');
    if (row.rev) return { ready: true }; // a resend of the last piece
    const { size } = JSON.parse(row.data) as StoredFile, count = Math.ceil(size / FILE_PART);
    if (n >= count || bytes.byteLength !== Math.min(FILE_PART, size - n * FILE_PART)) throw new Refuse(400, 'Bad request');
    this.sql.exec('INSERT OR REPLACE INTO parts (file, n, bytes) VALUES (?, ?, ?)', id, n, bytes);
    const ready = this.rows<{ n: number }>('SELECT COUNT(*) AS n FROM parts WHERE file = ?', id)[0].n === count;
    if (ready) {
      const rev = this.rev() + 1;
      this.ctx.storage.transactionSync(() => { this.sql.exec('UPDATE files SET rev = ? WHERE id = ?', rev, id); this.setMeta('rev', rev); });
      this.broadcast({ t: 'changed', rev });
    }
    return { ready };
  }
  private getPart(id: string, n: number) {
    const row = this.rows<{ bytes: ArrayBuffer }>('SELECT p.bytes FROM parts p JOIN files f ON f.id = p.file WHERE p.file = ? AND p.n = ? AND f.rev > 0 AND f.data IS NOT NULL', id, n)[0];
    if (!row) throw new Refuse(404, 'Not found');
    return new Response(row.bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'no-store' } });
  }

  // ---- calendar link ----
  private setFeed(on: boolean): string | null {
    if (!on) { this.dropMeta('feed'); return null; }
    const key = `${this.ctx.id.toString()}.${randomToken(32)}`;
    this.setMeta('feed', key);
    return key;
  }
  private calendar(secret: string) {
    const key = this.meta<string>('feed');
    if (!key || !same(key.split('.')[1], secret)) throw new Refuse(404, 'Not found');
    return new Response(calendar(this.allTasks(), this.settings(), Date.now()), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300' } });
  }

  // ---- reminders ----
  private schedule(t: Task, s: Settings, now: number) {
    this.sql.exec('DELETE FROM reminders WHERE task = ?', t.id);
    const a = t.done ? null : anchor(t, s);
    if (!a) return;
    for (const m of new Set(t.remind)) {
      const at = a.at - m * MIN;
      if (at > now) this.sql.exec('INSERT OR IGNORE INTO reminders (task, at) VALUES (?, ?)', t.id, at);
    }
  }

  private nextDigest(s: Settings, now: number): number | null {
    if (!s.digest) return null;
    const today = localDate(now, s.tz);
    const at = zoned(today, s.digestTime, s.tz);
    return at > now ? at : zoned(addDays(today, 1), s.digestTime, s.tz);
  }

  private async setNextAlarm() {
    const now = Date.now(), s = this.settings();
    // Pin the digest moment so an alarm that runs a few ms late still knows it is due.
    const pinned = this.meta<{ at: number; key: string }>('digestAt');
    const key = `${s.digest}|${s.digestTime}|${s.tz}`;
    let digest = pinned?.key === key ? pinned.at : null;
    if (digest === null) {
      digest = this.nextDigest(s, now);
      if (digest) this.setMeta('digestAt', { at: digest, key }); else this.dropMeta('digestAt');
    }
    const r = this.rows<{ at: number | null }>('SELECT MIN(at) AS at FROM (SELECT at FROM reminders UNION ALL SELECT at FROM outbox)')[0].at;
    const next = Math.min(r ?? Infinity, digest ?? Infinity);
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(Math.max(next, now + 5)); else await this.ctx.storage.deleteAlarm();
  }

  private when(t: Task, now: number, s: Settings): MailLine {
    const byStart = startsWhenDue(t), day = t.due || t.day, time = t.due && !byStart ? t.dueTime : t.time;
    const today = localDate(now, s.tz);
    const d = new Date(`${day}T12:00:00Z`);
    const name = day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : day === addDays(today, -1) ? 'yesterday'
      : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const clock = time ? ' at ' + new Date(`2000-01-01T${time}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).replace(/\u202f/g, ' ') : '';
    const late = !!t.due && (t.due < today || (t.due === today && !!t.dueTime && t.dueTime < localTime(now, s.tz)));
    return { title: t.title, notes: [t.place && `Where: ${t.place}`, t.people && `With: ${t.people}`, webLink(t.link), t.notes].filter(Boolean).join('\n'), late, when: (t.due && !byStart ? (late ? 'was due ' : 'due ') : 'planned ') + name + clock };
  }

  async alarm() {
    try {
      await this.ring();
    } catch (e) {
      // Whatever went wrong, later reminders must still get their turn.
      console.error('reminder run failed', e instanceof Error ? e.stack : e);
      await this.ctx.storage.setAlarm(Date.now() + 5 * MIN);
    }
  }

  private async ring() {
    const now = Date.now(), s = this.settings();
    const appUrl = this.env.APP_URL || '';
    const fired: { task: Task; line: MailLine }[] = [];
    let digest: Mail | null = null;

    // Decide and record everything first. Nothing is sent twice if sending is interrupted.
    this.ctx.storage.transactionSync(() => {
      const due = this.rows<{ task: string }>('SELECT DISTINCT task FROM reminders WHERE at <= ?', now);
      this.sql.exec('DELETE FROM reminders WHERE at <= ?', now);
      for (const { task: id } of due) {
        const task = this.task(id);
        if (!task || task.done) continue;
        const line = this.when(task, now, s);
        fired.push({ task, line });
        if (s.pushReminders) this.sql.exec('INSERT INTO notices (at, title, body, task) VALUES (?, ?, ?, ?)', now, task.title, capital(line.when), id);
      }
      this.sql.exec('DELETE FROM notices WHERE at < ? AND id < (SELECT MAX(id) FROM notices)', now - 7 * DAY);
      if (fired.length && s.emailReminders) this.queue(reminderMail(fired.map((f) => f.line), appUrl), now);
      const pinned = this.meta<{ at: number }>('digestAt');
      if (s.digest && pinned && pinned.at <= now) {
        digest = this.digest(s, now, appUrl);
        if (digest) this.queue(digest, now);
        this.dropMeta('digestAt');
      }
    });

    if (fired.length && s.pushReminders) {
      this.broadcast({ t: 'notice' });
      await Promise.all(fired.map((f) => this.pushAll({ title: f.task.title, body: capital(f.line.when), taskId: f.task.id })));
    }
    await this.flushMail();
    await this.setNextAlarm();
  }

  private queue(mail: Mail, at: number) { this.sql.exec('INSERT INTO outbox (mail, tries, at) VALUES (?, 0, ?)', JSON.stringify(mail), at); }

  private async flushMail() {
    const to = this.meta<string>('email');
    if (!to) return;
    for (const m of this.rows<{ id: number; mail: string; tries: number }>('SELECT id, mail, tries FROM outbox WHERE at <= ? ORDER BY id LIMIT 10', Date.now())) {
      try {
        await sendMail(this.env, to, JSON.parse(m.mail));
        this.sql.exec('DELETE FROM outbox WHERE id = ?', m.id);
      } catch (e) {
        console.error('reminder email failed', m.tries, String(e));
        const wait = [1, 5, 30, 120][m.tries];
        if (wait) this.sql.exec('UPDATE outbox SET tries = tries + 1, at = ? WHERE id = ?', Date.now() + wait * MIN, m.id);
        else this.sql.exec('DELETE FROM outbox WHERE id = ?', m.id);
      }
    }
  }

  private digest(s: Settings, now: number, appUrl: string): Mail | null {
    const today = localDate(now, s.tz);
    const open = this.allTasks().filter((t) => !t.done);
    const line = (t: Task) => this.when(t, now, s);
    const byTime = (a: Task, b: Task) => (a.time || '99').localeCompare(b.time || '99');
    const late = open.filter((t) => t.due && t.due < today);
    const planned = open.filter((t) => t.day === today && !late.includes(t)).sort(byTime);
    const due = open.filter((t) => t.due === today && !planned.includes(t));
    const soon = open.filter((t) => t.due > today && t.due <= addDays(today, 3) && !planned.includes(t)).sort((a, b) => a.due.localeCompare(b.due));
    if (!late.length && !planned.length && !due.length && !soon.length) return null;
    const heading = `Your ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekday(today)]}`;
    return digestMail(heading, [
      { name: 'Overdue', items: late.map(line) }, { name: 'Planned today', items: planned.map((t) => t.due && !startsWhenDue(t) ? line(t) : { ...line(t), when: t.time ? line(t).when.replace('planned today at ', '') : 'any time' }) },
      { name: 'Due today', items: due.map(line) }, { name: 'Due in the next three days', items: soon.map(line) },
    ], appUrl);
  }

  // ---- phone and browser notifications ----
  private addPush(b: Record<string, unknown>, sid: string) {
    const { endpoint, p256dh, auth } = b as Record<string, string>;
    let ok = false;
    try { ok = isPushService(endpoint) && unb64u(p256dh).length === 65 && unb64u(auth).length === 16; } catch { /* malformed */ }
    if (!ok) throw new Refuse(400, "This browser's notification service isn't supported.");
    this.sql.exec('DELETE FROM push WHERE session = ?', sid);
    this.sql.exec('INSERT OR REPLACE INTO push (endpoint, p256dh, auth, session) VALUES (?, ?, ?, ?)', endpoint, p256dh, auth, sid);
    return json({ ok: true });
  }

  private async pushAll(payload: { title: string; body: string; taskId: string }) {
    const targets = this.rows<{ endpoint: string; p256dh: string; auth: string; session: string }>('SELECT * FROM push');
    return Promise.all(targets.map(async (t) => {
      let r = await sendPush(this.env, t, payload);
      if (r === 'failed') r = await sendPush(this.env, t, payload);
      if (r === 'gone') this.sql.exec('DELETE FROM push WHERE endpoint = ?', t.endpoint);
      return { session: t.session, r };
    }));
  }

  private async test(b: Record<string, unknown>, sid: string) {
    this.limit('test', 'any', 10, 10, HOUR);
    if (b.channel === 'email') {
      try {
        await sendMail(this.env, this.meta<string>('email')!, reminderMail([{ title: 'Email reminders are working', when: 'test from Settings' }], this.env.APP_URL || ''));
      } catch (e) {
        console.error('test email failed', String(e));
        throw new Refuse(502, "The test email couldn't be sent. Check the email settings on the server.");
      }
      return json({ ok: true });
    }
    // The same two ways a reminder travels: a push to phones and browsers, a notice to open apps.
    const note = { title: 'Notifications are working', body: 'Reminders will show up like this.' };
    this.sql.exec('INSERT INTO notices (at, title, body, task) VALUES (?, ?, ?, ?)', Date.now(), note.title, note.body, '');
    this.broadcast({ t: 'notice' });
    const here = (await this.pushAll({ ...note, taskId: '' })).find((x) => x.session === sid);
    if (here && here.r !== 'ok') throw new Refuse(502, "The notification couldn't be delivered. Turn notifications off and on again.");
    return json({ ok: true });
  }
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
