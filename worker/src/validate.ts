import type { HabitPatch, NotePatch, Op, Settings, TaskPatch } from '../../shared/types.ts';
import { toUtc, fromUtc, validTz } from '../../shared/time.ts';

const isDate = (v: unknown) => typeof v === 'string' && (v === '' || (/^(19|20|21)\d\d-\d\d-\d\d$/.test(v) && fromUtc(toUtc(v)) === v));
const isTime = (v: unknown) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isText = (max: number) => (v: unknown) => typeof v === 'string' && v.length <= max;
const isBool = (v: unknown) => typeof v === 'boolean';
const isInt = (lo: number, hi: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isOffsets = (v: unknown) => Array.isArray(v) && v.length <= 8 && v.every(isInt(0, 60 * 24 * 60));

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && !!v && !Array.isArray(v);
const isSteps = (v: unknown) => Array.isArray(v) && v.length <= 50 && v.every((s) => isRecord(s) && Object.keys(s).length === 2 && isText(300)(s.text) && isBool(s.done));
const isTimer = (v: unknown) => v === null || (isRecord(v) && Object.keys(v).length === 5 && isInt(0, 1e14)(v.end) && isInt(1, 240)(v.mins)
  && isBool(v.rest) && isInt(0, 240 * 60000)(v.left) && (v.task === '' || isId(v.task)));
const isMarks = (v: unknown) => isRecord(v) && Object.keys(v).length <= 60 && Object.entries(v).every(([d, on]) => d !== '' && isDate(d) && isBool(on));

const TASK: Record<string, (v: unknown) => boolean> = {
  title: isText(500), notes: isText(10000), place: isText(300), people: isText(300), link: isText(2000), day: isDate, due: isDate,
  time: (v) => v === '' || isTime(v), dueTime: (v) => v === '' || isTime(v),
  priority: isInt(0, 1), list: isInt(0, 7),
  repeat: (v) => ['', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'].includes(v as string),
  remind: isOffsets, steps: isSteps, color: isInt(0, 30), mins: isInt(0, 1440), doing: isBool, monthDay: isInt(0, 31), done: isBool, doneAt: isInt(0, 1e14), created: isInt(0, 1e14),
};
const SETTINGS: Record<string, (v: unknown) => boolean> = {
  tz: (v) => typeof v === 'string' && v.length < 64 && validTz(v),
  morning: isTime, digestTime: isTime, weekStart: isInt(0, 1),
  lists: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 8 && v.every(isText(40)),
  emailReminders: isBool, pushReminders: isBool, digest: isBool, twoStep: isBool, defaultRemind: isOffsets, timer: isTimer,
};
const NOTE: typeof TASK = { title: isText(200), body: isText(10000), pinned: isBool, created: isInt(0, 1e14), updated: isInt(0, 1e14) };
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

const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w~-]{6,80}$/.test(v);

export function readOp(raw: unknown): Op | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || !isId(o.id)) return null;
  if (o.kind === 'settings') {
    const patch = clean(o.patch, SETTINGS);
    return patch && { id: o.id, kind: 'settings', patch: patch as Partial<Settings> };
  }
  if ((o.kind === 'habit' || o.kind === 'note') && isId(o.key)) {
    if (o.patch === null) return { id: o.id, kind: o.kind, key: o.key, patch: null };
    const patch = clean(o.patch, o.kind === 'habit' ? HABIT : NOTE);
    return patch && ({ id: o.id, kind: o.kind, key: o.key, patch: patch as HabitPatch & NotePatch });
  }
  if (o.kind !== 'task' || !isId(o.key)) return null;
  if (o.patch === null) return { id: o.id, kind: 'task', key: o.key, patch: null };
  const patch = clean(o.patch, TASK);
  return patch && { id: o.id, kind: 'task', key: o.key, patch: patch as TaskPatch };
}

export const isEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 200 && /^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(v);
export const isAuthKey = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{43}$/.test(v);
