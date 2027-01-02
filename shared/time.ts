import type { Repeat, Settings, Task } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

/** Calendar maths on YYYY-MM-DD strings, done in UTC so daylight saving never shifts a day. */
export const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * 864e5);
export const weekday = (d: string) => new Date(toUtc(d)).getUTCDay();
export const dayDiff = (a: string, b: string) => Math.round((toUtc(a) - toUtc(b)) / 864e5);
export const weekStartOf = (d: string, start: number) => addDays(d, -((weekday(d) - start + 7) % 7));

/** Adds months, clamping to the last day (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(d: string, n: number, want = +d.slice(8, 10)): string {
  const m = +d.slice(0, 4) * 12 + (+d.slice(5, 7) - 1) + n;
  const y = Math.floor(m / 12), mo = m - y * 12;
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return `${y}-${pad(mo + 1)}-${pad(Math.min(want, last))}`;
}

export function nextDate(d: string, repeat: Repeat, want?: number): string {
  switch (repeat) {
    case 'daily': return addDays(d, 1);
    case 'weekdays': {
      let n = addDays(d, 1);
      while (weekday(n) === 0 || weekday(n) === 6) n = addDays(n, 1);
      return n;
    }
    case 'weekly': return addDays(d, 7);
    case 'monthly': return addMonths(d, 1, want || undefined);
    case 'yearly': return addMonths(d, 12, want || undefined);
    default: return d;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function wall(ms: number, tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(ms)) p[x.type] = x.value;
  return p;
}

export function localDate(ms: number, tz: string) {
  const p = wall(ms, tz);
  return `${p.year}-${p.month}-${p.day}`;
}
export function localTime(ms: number, tz: string) {
  const p = wall(ms, tz);
  return `${p.hour}:${p.minute}`;
}

/** The instant at which a wall clock in `tz` shows this date and time. */
export function zoned(day: string, time: string, tz: string): number {
  const want = toUtc(day) + (+time.slice(0, 2) * 60 + +time.slice(3, 5)) * 60000;
  const offset = (ms: number) => {
    const p = wall(ms, tz);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  };
  const first = want - offset(want);
  const second = want - offset(first);
  // Inside the hour skipped in spring the two disagree; the later one lands just after the gap.
  return offset(second) === want - second ? second : Math.max(first, second);
}

export function validTz(tz: string) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export const startsWhenDue = (t: Pick<Task, 'day' | 'time' | 'due' | 'dueTime'>) => !!t.due && t.due === t.day && !!t.time && !t.dueTime;
/** What reminders count back from. */
export function anchor(t: Pick<Task, 'day' | 'time' | 'due' | 'dueTime'>, s: Pick<Settings, 'tz' | 'morning'>) {
  // Starts at a set time on the day it is due: what matters is when it starts.
  if (startsWhenDue(t)) return { at: zoned(t.day, t.time, s.tz), kind: 'day' as const };
  if (t.due) return { at: zoned(t.due, t.dueTime || s.morning, s.tz), kind: 'due' as const };
  if (t.day) return { at: zoned(t.day, t.time || s.morning, s.tz), kind: 'day' as const };
  return null;
}
