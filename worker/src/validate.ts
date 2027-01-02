import { MAP_LINKS, MAP_NODES } from '../../shared/types.ts';
import type { FilePatch, HabitPatch, MapPatch, NotePatch, Op, ProjectPatch, Settings, TaskPatch } from '../../shared/types.ts';
import { toUtc, fromUtc, validTz } from '../../shared/time.ts';

const isDate = (v: unknown) => typeof v === 'string' && (v === '' || (/^(19|20|21)\d\d-\d\d-\d\d$/.test(v) && fromUtc(toUtc(v)) === v));
const isTime = (v: unknown) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isText = (max: number) => (v: unknown) => typeof v === 'string' && v.length <= max;
const isBool = (v: unknown) => typeof v === 'boolean';
const isInt = (lo: number, hi: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isOffsets = (v: unknown) => Array.isArray(v) && v.length <= 8 && v.every(isInt(0, 60 * 24 * 60));

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && !!v && !Array.isArray(v);
const isSteps = (v: unknown) => Array.isArray(v) && v.length <= 50 && v.every((s) => isRecord(s) && Object.keys(s).length === 2 && isText(300)(s.text) && isBool(s.done));
const isMarks = (v: unknown) => isRecord(v) && Object.keys(v).length <= 60 && Object.entries(v).every(([d, on]) => d !== '' && isDate(d) && isBool(on));

const isRef = (v: unknown) => v === '' || isId(v);
const TASK: Record<string, (v: unknown) => boolean> = {
  title: isText(500), notes: isText(10000), place: isText(300), people: isText(300), link: isText(2000), day: isDate, due: isDate,
  time: (v) => v === '' || isTime(v), dueTime: (v) => v === '' || isTime(v),
  priority: isInt(0, 1), project: isRef, list: isInt(0, 7),
  repeat: (v) => ['', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'].includes(v as string),
  remind: isOffsets, steps: isSteps, color: isInt(0, 30), mins: isInt(0, 1440), doing: isBool, hold: isText(16), monthDay: isInt(0, 31), done: isBool, doneAt: isInt(0, 1e14), created: isInt(0, 1e14),
};
const SETTINGS: Record<string, (v: unknown) => boolean> = {
  tz: (v) => typeof v === 'string' && v.length < 64 && validTz(v),
  morning: isTime, digestTime: isTime, weekStart: isInt(0, 1),
  lists: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 8 && v.every(isText(40)),
  emailReminders: isBool, pushReminders: isBool, digest: isBool, twoStep: isBool, defaultRemind: isOffsets,
};
const NOTE: typeof TASK = { title: isText(200), body: isText(20000), project: isRef, pinned: isBool, created: isInt(0, 1e14), updated: isInt(0, 1e14) };
/** A few small records by id. Ids are plain letters and digits, which rules out names like __proto__. */
const isParts = (max: number, rules: typeof TASK) => (v: unknown) => isRecord(v) && Object.keys(v).length <= max && Object.entries(v).every(([k, p]) =>
  /^[a-z0-9]{6,40}$/.test(k) && (p === null || (isRecord(p) && Object.entries(p).every(([f, x]) => Object.hasOwn(rules, f) && rules[f](x)))));
const MAP: typeof TASK = {
  title: isText(200), project: isRef, created: isInt(0, 1e14), updated: isInt(0, 1e14),
  nodes: isParts(MAP_NODES, { x: isInt(-50000, 50000), y: isInt(-50000, 50000), text: isText(500), color: isInt(0, 30), done: isBool, task: isRef, doc: (v) => v === '' || (typeof v === 'string' && /^(note|file):/.test(v) && isId(v.slice(5))) }),
  links: isParts(MAP_LINKS, { a: (v) => typeof v === 'string' && /^[a-z0-9]{6,40}$/.test(v), b: (v) => typeof v === 'string' && /^[a-z0-9]{6,40}$/.test(v), text: isText(200) }),
};
const PROJECT: typeof TASK = {
  title: isText(200), about: isText(5000), color: isInt(0, 30), status: isInt(0, 2), due: isDate, created: isInt(0, 1e14), updated: isInt(0, 1e14),
  links: (v) => Array.isArray(v) && v.length <= 30 && v.every((l) => isRecord(l) && Object.keys(l).length === 2 && isText(100)(l.name) && isText(2000)(l.url)),
};
/** Only the label can change this way. Files come in through their own route, which knows their real size. */
const FILE: typeof TASK = { name: (v) => isText(200)(v) && !!(v as string).trim(), project: isRef, updated: isInt(0, 1e14) };
const HABIT: typeof TASK = { name: (v) => isText(100)(v) && (v as string).trim() !== '', list: isInt(0, 7), goal: isInt(1, 7), created: isInt(0, 1e14), mark: isMarks };

function clean(patch: unknown, rules: typeof TASK): Record<string, unknown> | null {
  if (typeof patch !== 'object' || !patch || Array.isArray(patch)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!Object.hasOwn(rules, k)) continue; // newer clients may send fields this version doesn't know
    if (!rules[k](v)) return null;
    out[k] = v;
  }
  return out;
}

export const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w~-]{6,80}$/.test(v);

export function readOp(raw: unknown): Op | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || !isId(o.id)) return null;
  if (o.kind === 'settings') {
    const patch = clean(o.patch, SETTINGS);
    return patch && { id: o.id, kind: 'settings', patch: patch as Partial<Settings> };
  }
  if ((o.kind === 'habit' || o.kind === 'note' || o.kind === 'map' || o.kind === 'project' || o.kind === 'file') && isId(o.key)) {
    if (o.patch === null) return { id: o.id, kind: o.kind, key: o.key, patch: null };
    const patch = clean(o.patch, { habit: HABIT, note: NOTE, map: MAP, project: PROJECT, file: FILE }[o.kind]);
    return patch && ({ id: o.id, kind: o.kind, key: o.key, patch: patch as HabitPatch & NotePatch & MapPatch & ProjectPatch & FilePatch });
  }
  if (o.kind !== 'task' || !isId(o.key)) return null;
  if (o.patch === null) return { id: o.id, kind: 'task', key: o.key, patch: null };
  const patch = clean(o.patch, TASK);
  return patch && { id: o.id, kind: 'task', key: o.key, patch: patch as TaskPatch };
}

export const isEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 200 && /^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(v);
export const isAuthKey = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{43}$/.test(v);
