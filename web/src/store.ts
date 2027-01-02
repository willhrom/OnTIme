import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_SETTINGS, EMPTY_TASK, mergeHabit, mergeMap, mergeNote, mergeProject, FILE_MAX, FILE_PART } from '../../shared/types.ts';
import type { FilePatch, Habit, HabitPatch, MapPatch, MindMap, Note, NotePatch, Notice, Op, Project, ProjectPatch, Settings, StoredFile, Task, TaskPatch } from '../../shared/types.ts';
import { addDays, dayDiff, localDate, nextDate } from '../../shared/time.ts';
import { API, ApiError, api } from './auth.ts';

/**
 * Offline-first. `base` is what the server last confirmed; edits wait as separate ops and are
 * laid over it, so the screen updates instantly and nothing is lost without a connection.
 */
interface Base { rev: number; tasks: Record<string, Task>; habits: Record<string, Habit>; notes: Record<string, Note>; maps: Record<string, MindMap>; projects: Record<string, Project>; files: Record<string, StoredFile>; settings: Settings }
interface Session { token: string; email: string }
type Status = 'live' | 'connecting' | 'offline';

const P = 'ontime.'; // github.io storage is shared with the owner's other sites
const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(P + k) || 'null'); } catch { return null; } };
let warned = false;
/** False when this device has no room left. The app carries on from memory. */
const write = (k: string, v: unknown): boolean => {
  try { localStorage.setItem(P + k, JSON.stringify(v)); return true; } catch {
    if (!warned) { warned = true; setTimeout(() => say("This device's storage is full. OnTime still syncs, but can't keep a copy for offline use.", undefined, undefined, true)); }
    return false;
  }
};
const opKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(P + 'op.')).sort();
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const demo = new URLSearchParams(location.search).has('demo');
const emptyBase = (): Base => ({ rev: 0, tasks: {}, habits: {}, notes: {}, maps: {}, projects: {}, files: {}, settings: { ...DEFAULT_SETTINGS, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } });

let session = demo ? { token: '', email: 'demo' } : read<Session>('session');
let base = (demo ? null : read<Base>('base')) ?? emptyBase();
// A copy saved before maps, projects and files existed: fetch everything once, in case another device already made some.
if (!base.maps || !base.projects || !base.files) base = { ...emptyBase(), ...base, rev: 0 };
let ops: Op[] = demo ? [] : opKeys().map((k) => read<Op>(k.slice(P.length))!).filter(Boolean);
/** Changes that didn't fit in storage and live only in memory until they're sent. */
const unsaved = new Set<string>();
let status: Status = 'connecting';
export interface Toast { id: number; text: string; action?: string; run?: () => void; sticky?: boolean }
let toasts: Toast[] = [];
let view = compute();
const listeners = new Set<() => void>();
const noticeHandlers = new Set<(n: Notice) => void>();

function compute() {
  const tasks = { ...base.tasks }, habits = { ...base.habits }, notes = { ...base.notes }, maps = { ...base.maps }, projects = { ...base.projects }, files = { ...base.files };
  let settings = { ...DEFAULT_SETTINGS, ...base.settings };
  for (const op of ops) {
    if (op.kind === 'settings') settings = { ...settings, ...op.patch };
    else if (op.kind === 'habit') {
      if (op.patch === null) delete habits[op.key];
      else if (habits[op.key] || op.patch.created) habits[op.key] = mergeHabit(op.key, habits[op.key], op.patch);
    }
    else if (op.kind === 'note') {
      if (op.patch === null) delete notes[op.key];
      else if (notes[op.key] || op.patch.created) notes[op.key] = mergeNote(op.key, notes[op.key], op.patch);
    }
    else if (op.kind === 'map') {
      if (op.patch === null) delete maps[op.key];
      else if (maps[op.key] || op.patch.created) maps[op.key] = mergeMap(op.key, maps[op.key], op.patch);
    }
    else if (op.kind === 'file') {
      if (op.patch === null) delete files[op.key];
      else if (files[op.key]) files[op.key] = { ...files[op.key], ...op.patch };
    }
    else if (op.kind === 'project') {
      if (op.patch === null) delete projects[op.key];
      else if (projects[op.key] || op.patch.created) projects[op.key] = mergeProject(op.key, projects[op.key], op.patch);
    }
    else if (op.patch === null) delete tasks[op.key];
    else if (tasks[op.key] || op.patch.title) tasks[op.key] = { ...EMPTY_TASK, ...tasks[op.key], ...op.patch, id: op.key };
  }
  return { session, status, settings, tasks: Object.values(tasks), byId: tasks, habits: Object.values(habits).sort((a, b) => a.created - b.created), notes: Object.values(notes).sort((a, b) => +b.pinned - +a.pinned || b.updated - a.updated), maps: Object.values(maps).sort((a, b) => b.created - a.created), projects: Object.values(projects).sort((a, b) => a.status - b.status || a.created - b.created), projectById: projects, files: Object.values(files).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), fileById: files, uploads, waiting: ops.length, toasts, today: localDate(Date.now(), settings.tz) };
}
export type View = ReturnType<typeof compute>;
function emit() { view = compute(); for (const l of listeners) l(); }
export const state = () => view;
export function useStore(): View {
  const [, set] = useState(0);
  useEffect(() => { const l = () => set((n) => n + 1); listeners.add(l); l(); return () => { listeners.delete(l); }; }, []);
  return view;
}
export const onNotice = (f: (n: Notice) => void) => { noticeHandlers.add(f); };

// ---- messages ----
let toastId = 0;
export function say(text: string, action?: string, run?: () => void, sticky = false) {
  const t = { id: ++toastId, text, action, run, sticky };
  toasts = [...toasts.filter((x) => x.sticky).slice(-1), t];
  emit();
  if (!sticky) setTimeout(() => hush(t.id), action ? 7000 : 4500);
}
export const hush = (id: number) => { toasts = toasts.filter((t) => t.id !== id); emit(); };

// ---- changes ----
let seq = 0;
function push(...list: Op[]) {
  for (const op of list) {
    ops.push(op);
    if (!demo && !write(`op.${Date.now()}.${String(++seq).padStart(5, '0')}.${op.id}`, op)) unsaved.add(op.id);
  }
  emit();
  if (!demo) queueSync(60);
}
const taskOp = (key: string, patch: TaskPatch | null): Op => ({ id: newId(), kind: 'task', key, patch });

export function addTask(t: TaskPatch & { title: string }) {
  const id = newId();
  push(taskOp(id, { ...EMPTY_TASK, ...t, created: Date.now() }));
  return id;
}
export function editTask(id: string, patch: TaskPatch) {
  if (!Object.keys(patch).length) return;
  // Moving a repeating task by hand gives it a new day of the month.
  const moved = ('day' in patch || 'due' in patch || 'repeat' in patch) && view.byId[id]?.monthDay;
  push(taskOp(id, moved ? { ...patch, monthDay: 0 } : patch));
}
export function removeTask(t: Task) {
  push(taskOp(t.id, null));
  say(`Deleted “${short(t.title)}”`, 'Undo', () => { const { id, ...rest } = t; push(taskOp(id, rest)); });
}
export const editHabit = (id: string, patch: HabitPatch) => push({ id: newId(), kind: 'habit', key: id, patch });
export const addHabit = (patch: HabitPatch & { name: string }) => editHabit(newId(), { ...patch, created: Date.now() });
export function removeHabit(h: Habit) {
  push({ id: newId(), kind: 'habit', key: h.id, patch: null });
  say(`Deleted “${short(h.name)}”`, 'Undo', () => {
    const { id, log, ...rest } = h, days = Object.keys(log);
    editHabit(id, rest);
    for (let i = 0; i < days.length; i += 60) editHabit(id, { mark: Object.fromEntries(days.slice(i, i + 60).map((d) => [d, true])) });
  });
}
export const editNote = (id: string, patch: NotePatch) => push({ id: newId(), kind: 'note', key: id, patch: { ...patch, updated: Date.now() } });
export function addNote(patch: NotePatch = {}) { const id = newId(); editNote(id, { ...patch, created: Date.now() }); return id; }
export function removeNote(n: Note) {
  push({ id: newId(), kind: 'note', key: n.id, patch: null });
  say(`Deleted “${short(n.title || 'Untitled')}”`, 'Undo', () => { const { id, ...rest } = n; editNote(id, rest); });
}
export const editMap = (id: string, patch: MapPatch) => push({ id: newId(), kind: 'map', key: id, patch: { ...patch, updated: Date.now() } });
export function addMap(patch: MapPatch = {}) { const id = newId(); editMap(id, { ...patch, created: Date.now() }); return id; }
export function removeMap(m: MindMap) {
  push({ id: newId(), kind: 'map', key: m.id, patch: null });
  say(`Deleted “${short(m.title || 'Untitled map')}”`, 'Undo', () => { const { id, ...rest } = m; editMap(id, rest); });
}
export const editProject = (id: string, patch: ProjectPatch) => push({ id: newId(), kind: 'project', key: id, patch: { ...patch, updated: Date.now() } });
export function addProject(patch: ProjectPatch = {}) { const id = newId(); editProject(id, { color: 1 + (Object.keys(view.projectById).length % 5), ...patch, created: Date.now() }); return id; }
/** What was in it stays, just without a project. */
export function removeProject(p: Project) {
  push({ id: newId(), kind: 'project', key: p.id, patch: null });
  say(`Deleted “${short(p.title || 'Untitled project')}”. What was in it is kept.`, 'Undo', () => { const { id, ...rest } = p; editProject(id, rest); });
}
export const editFile = (id: string, patch: FilePatch) => push({ id: newId(), kind: 'file', key: id, patch: { ...patch, updated: Date.now() } });
export function removeFile(f: StoredFile) { push({ id: newId(), kind: 'file', key: f.id, patch: null }); say(`Deleted “${short(f.name)}”`); }
/** Files on their way up, and how far along they are. */
export interface Upload { id: string; name: string; project: string; part: number }
let uploads: Upload[] = [];
/** Sends one file. Gives back its id, or '' when it didn't work, which it has then already said. */
export async function upload(file: File, project: string): Promise<string> {
  const id = newId(), name = file.name.trim().slice(-200) || 'File', at = (part: number) => { uploads = [...uploads.filter((u) => u.id !== id), { id, name, project, part }]; emit(); };
  if (!file.size) { say(`“${short(name)}” is empty.`); return ''; }
  if (file.size > FILE_MAX) { say(`“${short(name)}” is too big. Files can be up to ${FILE_MAX / FILE_PART} MB.`); return ''; }
  if (demo) { demoFiles.set(id, file); base = { ...base, files: { ...base.files, [id]: { id, name, size: file.size, project, created: Date.now(), updated: Date.now() } } }; emit(); return id; }
  const me = session;
  if (!me) return '';
  let started = false;
  try {
    at(0);
    await api.newFile(me.token, { id, name, size: file.size, project }); started = true;
    const count = Math.ceil(file.size / FILE_PART);
    for (let n = 0; n < count; n++) { await api.putPart(me.token, id, n, file.slice(n * FILE_PART, (n + 1) * FILE_PART)); at((n + 1) / count); }
    queueSync(0);
    return id;
  } catch (e) {
    say(`Couldn't add “${short(name)}”. ${(e as Error).message}`);
    if (started && session === me) push({ id: newId(), kind: 'file', key: id, patch: null });
    return '';
  } finally { uploads = uploads.filter((u) => u.id !== id); emit(); }
}
const demoFiles = new Map<string, Blob>();
export async function download(f: StoredFile): Promise<Blob> {
  if (demo) return demoFiles.get(f.id) ?? new Blob(['This is a sample file.']);
  const got: ArrayBuffer[] = [];
  for (let n = 0; n < Math.ceil(f.size / FILE_PART); n++) got.push(await api.getPart(session!.token, f.id, n));
  return new Blob(got);
}
export const editSettings = (patch: Partial<Settings>) => push({ id: newId(), kind: 'settings', patch });
export const short = (s: string) => (s.length > 40 ? s.slice(0, 38) + '…' : s);

const nextId = (id: string) => { const [a, n] = id.split('~'); return `${a}~${(+n || 0) + 1}`; };
/** Ticks a task. A repeating one also gets its next occurrence, under an id every device agrees on. */
export function setDone(t: Task, done: boolean) {
  const list = [taskOp(t.id, { done, doneAt: done ? Date.now() : 0, doing: false })];
  if (t.repeat && (t.day || t.due)) {
    const next = view.byId[nextId(t.id)];
    if (done && !next) {
      const main = t.day || t.due;
      const want = t.monthDay || +main.slice(8);
      let to = nextDate(main, t.repeat, want);
      while (to < view.today) to = nextDate(to, t.repeat, want);
      const shift = dayDiff(to, main), { id: _, ...rest } = t;
      list.push(taskOp(nextId(t.id), { ...rest, monthDay: t.repeat === 'monthly' || t.repeat === 'yearly' ? want : 0, day: t.day && addDays(t.day, shift), due: t.due && addDays(t.due, shift), steps: t.steps.map((x) => ({ ...x, done: false })), doing: false, done: false, doneAt: 0, created: Date.now() }));
    } else if (!done && next && !next.done) list.push(taskOp(next.id, null));
  }
  push(...list);
}

// ---- sync ----
let timer: ReturnType<typeof setTimeout> | undefined, running = false, again = false, failures = 0, busyUntil = 0, recent: number[] = [];
/** Changes go out at once. Only a flood (over 12 requests in 5 seconds) is gathered into two a second. */
export function queueSync(ms = 0) {
  const now = Date.now();
  clearTimeout(timer);
  recent = recent.filter((t) => now - t < 5000);
  timer = setTimeout(sync, Math.max(ms, busyUntil - now, recent.length > 12 ? recent[recent.length - 1] + 500 - now : 0));
}

async function sync() {
  if (demo || !session) return;
  if (running) { again = true; return; }
  running = true;
  recent.push(Date.now());
  const me = session, sending = ops.slice(0, 200);
  try {
    const last = read<number>('notice');
    const r = await api.sync(me.token, { since: base.rev, ops: sending, ...(last === null ? {} : { noticesAfter: last }) });
    if (session !== me) return;
    // Another tab may already have saved something newer; then only the sent changes need clearing.
    const stale = !r.full && r.rev < base.rev;
    const tasks = r.full ? {} : { ...base.tasks };
    for (const t of r.tasks) tasks[t.id] = t;
    const habits = r.full ? {} : { ...base.habits };
    for (const h of r.habits) habits[h.id] = h;
    const notes = r.full ? {} : { ...base.notes };
    for (const n of r.notes) notes[n.id] = n;
    const maps = r.full ? {} : { ...base.maps };
    for (const m of r.maps ?? []) maps[m.id] = m;
    const projects = r.full ? {} : { ...base.projects };
    for (const p of r.projects ?? []) projects[p.id] = p;
    const files = r.full ? {} : { ...base.files };
    for (const f of r.files ?? []) files[f.id] = f;
    for (const id of r.gone) { delete files[id]; delete projects[id]; delete tasks[id]; delete habits[id]; delete notes[id]; delete maps[id]; }
    if (!stale) base = { rev: r.rev, tasks, habits, notes, maps, projects, files, settings: r.settings ?? base.settings };
    if (!stale) write('base', base);
    const sent = new Set(sending.map((o) => o.id));
    for (const k of opKeys()) if (sent.has(k.slice(k.lastIndexOf('.') + 1))) localStorage.removeItem(k);
    for (const id of sent) unsaved.delete(id);
    ops = ops.filter((o) => !sent.has(o.id));
    write('notice', Math.max(last ?? 0, r.lastNotice));
    if (r.rejected.length) say("The server didn't accept one of your changes, so it was undone.");
    failures = 0;
    if (status === 'offline') status = 'live';
    emit();
    for (const n of r.notices) if (n.id > (last ?? 0)) for (const h of noticeHandlers) h(n);
    if (stale || ops.length) again = true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { if (session === me) { forget(); say('You were signed out on this device.'); } }
    // Being asked to slow down isn't being offline.
    else if (e instanceof ApiError && e.status === 429) { busyUntil = Date.now() + 5000; queueSync(5000); }
    else { status = 'offline'; failures++; emit(); queueSync(Math.min(60000, 2000 * 2 ** failures)); }
  } finally {
    running = false;
    if (again) { again = false; queueSync(); }
  }
}

// ---- live connection ----
let ws: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | undefined, tries = 0, pongDue = 0;
function connect() {
  clearTimeout(retry);
  if (demo || !session || (ws && ws.readyState <= 1)) return;
  const sock = (ws = new WebSocket(API.replace(/^http/, 'ws') + '/live', ['ontime', 't.' + session.token]));
  // Belongs to this socket alone, so replacing the socket can't leave it running.
  let beat: ReturnType<typeof setInterval> | undefined;
  const drop = () => {
    clearInterval(beat);
    if (ws !== sock) return;
    ws = null;
    if (!session) return;
    status = navigator.onLine ? 'connecting' : 'offline'; emit();
    retry = setTimeout(connect, Math.min(30000, 500 * 2 ** tries++) * (0.6 + Math.random() * 0.8));
  };
  sock.onopen = () => {
    if (ws !== sock) { sock.close(); return; }
    tries = 0; pongDue = 0; status = 'live'; emit(); queueSync();
    clearInterval(beat);
    beat = setInterval(() => {
      if (ws !== sock) { clearInterval(beat); return; }
      if (pongDue && Date.now() > pongDue) { sock.close(); drop(); return; }
      pongDue ||= Date.now() + 15000;
      sock.send('ping');
    }, 25000);
  };
  sock.onmessage = (e) => {
    if (ws !== sock) return;
    pongDue = 0;
    if (e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.t === 'notice' || (m.t === 'changed' && m.rev > base.rev)) queueSync();
  };
  sock.onclose = (e) => { drop(); if (e.code === 4001) queueSync(); };
  sock.onerror = () => sock.close();
}
/** Called on wake, focus and reconnect: phones and laptops drop sockets silently. */
function wake() {
  if (demo || !session || document.visibilityState === 'hidden') return;
  if (ws?.readyState === 1) { pongDue ||= Date.now() + 5000; ws.send('ping'); setTimeout(() => { if (pongDue && Date.now() > pongDue) { const s = ws; ws = null; s?.close(); connect(); } }, 5500); }
  else { tries = 0; connect(); }
  queueSync();
}

export function boot() {
  if (demo) { status = 'live'; emit(); return; }
  addEventListener('online', wake);
  addEventListener('focus', wake);
  addEventListener('offline', () => { status = 'offline'; emit(); });
  document.addEventListener('visibilitychange', wake);
  addEventListener('storage', (e) => {
    if (!e.key?.startsWith(P)) return;
    const s = read<Session>('session');
    if (s?.token !== session?.token) { location.reload(); return; }
    if (e.key === P + 'base') { const b = read<Base>('base'); if (b && b.files && b.rev > base.rev) base = b; }
    ops = [...opKeys().map((k) => read<Op>(k.slice(P.length))!).filter(Boolean), ...ops.filter((o) => unsaved.has(o.id))];
    emit();
  });
  // Roll over to the new day at midnight without a reload.
  setInterval(() => { if (localDate(Date.now(), view.settings.tz) !== view.today) emit(); }, 30000);
  if (session) { connect(); queueSync(); }
}

export function signedIn(token: string, email: string) {
  forget();
  session = { token, email: email.trim().toLowerCase() };
  write('session', session);
  status = 'connecting';
  emit(); connect(); queueSync();
}
/** Removes everything this device holds. */
export function forget() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(P) && k !== P + 'theme') localStorage.removeItem(k);
  session = null; base = emptyBase(); ops = []; unsaved.clear(); warned = false;
  const s = ws; ws = null; clearTimeout(retry); s?.close();
  emit();
}
export function loadDemo(tasks: Task[], habits: Habit[], notes: Note[], maps: MindMap[], projects: Project[], files: StoredFile[]) { const e = emptyBase(); base = { ...e, rev: 1, files: Object.fromEntries(files.map((f) => [f.id, f])), projects: Object.fromEntries(projects.map((p) => [p.id, p])), maps: Object.fromEntries(maps.map((m) => [m.id, m])), habits: Object.fromEntries(habits.map((h) => [h.id, h])), notes: Object.fromEntries(notes.map((n) => [n.id, n])), tasks: Object.fromEntries(tasks.map((t) => [t.id, t])) }; emit(); }
