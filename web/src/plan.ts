import { COLORS } from '../../shared/types.ts';
import type { Habit, MapLink, MapNode, MindMap, Settings, Task } from '../../shared/types.ts';
import { addDays, dayDiff, nextDate, weekStartOf } from '../../shared/time.ts';

export interface Item { task: Task; kind: 'plan' | 'due' | 'ghost'; time: string }

const order = (a: Item, b: Item) =>
  +a.task.done - +b.task.done || (a.time || '99').localeCompare(b.time || '99') || b.task.priority - a.task.priority || a.task.created - b.task.created;

/** Sorts tasks into days for a range. A deadline on another day than the plan shows up as its own marker. */
export function layout(tasks: Task[], from: string, to: string): Map<string, Item[]> {
  const days = new Map<string, Item[]>();
  for (let d = from; d <= to; d = addDays(d, 1)) days.set(d, []);
  for (const t of tasks) {
    if (t.day) days.get(t.day)?.push({ task: t, kind: 'plan', time: t.time });
    if (t.due && t.due !== t.day) days.get(t.due)?.push({ task: t, kind: 'due', time: t.dueTime });
    if (t.repeat && !t.done) {
      // Later repeats don't exist until this one is ticked, so preview them.
      const first = t.day || t.due;
      if (!first) continue;
      const want = t.monthDay || +first.slice(8);
      for (let d = nextDate(first, t.repeat, want), i = 0; d <= to && i < 4000; d = nextDate(d, t.repeat, want), i++) days.get(d)?.push({ task: t, kind: 'ghost', time: t.day ? t.time : t.dueTime });
    }
  }
  for (const l of days.values()) l.sort(order);
  return days;
}
export const isLate = (t: Task, today: string) => !t.done && !!t.due && t.due < today;
export const leftOver = (tasks: Task[], today: string) => tasks.filter((t) => !t.done && ((t.day && t.day < today) || (!t.day && isLate(t, today))));

/** Days in a row for daily habits, weeks in a row that met the goal for the rest. Today still counts as open. */
export function streak(h: Habit, today: string, weekStart: Settings['weekStart']): string {
  let n = 0;
  if (h.goal === 7) {
    for (let d = h.log[today] ? today : addDays(today, -1); h.log[d]; d = addDays(d, -1)) n++;
    return n > 1 ? `${n} days in a row` : '';
  }
  const met = (w: string) => Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((d) => h.log[d]).length >= h.goal;
  const w = weekStartOf(today, weekStart);
  for (let d = met(w) ? w : addDays(w, -7); met(d); d = addDays(d, -7)) n++;
  return n > 1 ? `${n} weeks in a row` : '';
}
/** Minutes still to do. */
export const load = (items: Item[]) => items.reduce((n, i) => n + (i.kind === 'plan' && !i.task.done ? i.task.mins || 0 : 0), 0);
export const progress = (tasks: Task[], project: string) => { const mine = tasks.filter((t) => t.project === project); return { done: mine.filter((t) => t.done).length, total: mine.length }; };
export const spent = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

/** The color class of a task: its own, or its list's. */
export const ink = (t: Pick<Task, 'color' | 'list'>) => `l${t.color ? (t.color - 1) % COLORS.length : t.list % 5}`;

const begins = (t: Pick<Task, 'day' | 'time'>) => (t.day && t.time ? `${t.day} ${t.time}` : '');
/** In progress: marked so by hand, or its start time has come. `now` is today's time, like 14:05. */
export const isDoing = (t: Omit<Task, 'id'>, today: string, now: string) => !t.done && (t.doing || (!!begins(t) && begins(t) <= `${today} ${now}` && t.hold !== begins(t)));
/** What to change to put a task in To do or Doing. */
export const asDoing = (t: Pick<Task, 'day' | 'time'>, on: boolean) => ({ doing: on, hold: on ? '' : begins(t) });

// ---- wording ----
const f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat(undefined, { ...o, timeZone: 'UTC' }); return (d: string) => x.format(new Date(d + 'T12:00:00Z')); };
export const dayName = f({ weekday: 'long' });
export const dayShort = f({ weekday: 'short' });
export const monthName = f({ month: 'long', year: 'numeric' });
export const dateShort = f({ month: 'short', day: 'numeric' });
export const dateLong = f({ weekday: 'long', month: 'long', day: 'numeric' });
export const dayNum = (d: string) => String(+d.slice(8));
export function relDay(d: string, today: string) {
  const n = dayDiff(d, today);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 1 && n < 7 ? dayShort(d) : dateShort(d);
}
const tf = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
export const clock = (t: string) => tf.format(new Date(`2000-01-01T${t}:00Z`)).replace(':00', '').replace(/\s?([AP])M/, (_, x) => x.toLowerCase() + 'm');
/** "11am to 12:30pm", or just the start when there is no length. */
export const range = (time: string, mins: number) => { const n = (+time.slice(0, 2) * 60 + +time.slice(3) + mins) % 1440; return mins ? `${clock(time)} to ${clock(`${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`)}` : clock(time); };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export function remindWords(m: number, timed: boolean): string {
  if (!m) return timed ? 'When it starts' : 'That morning';
  if (m % 10080 === 0) return `${many(m / 10080, 'week')} before`;
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), min = m % 60;
  return [d && many(d, 'day'), h && (d || min ? `${h} h` : many(h, 'hour')), min && `${min} min`].filter(Boolean).join(' ') + ' before';
}
/** The reminders offered, in minutes before. All-day items count from the morning, so only whole days make sense for them. */
export const REMIND = { timed: [0, 5, 10, 15, 30, 45, 60, 120, 180, 1440, 2880, 4320, 10080, 20160], allDay: [0, 1440, 2880, 4320, 7200, 10080, 20160, 43200] };
export const REMIND_MOST = 60 * 24 * 60;
export const REPEATS = { '': 'Never', daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' } as const;

// ---- maps ----
/** A card made into a task follows the task. */
export const cardDone = (n: MapNode, byId: Record<string, Task>) => byId[n.task]?.done ?? n.done;

/** The map as a checklist, nested by connection. Links that don't fit the nesting are named on their own line. */
export function outline(map: MindMap, byId: Record<string, Task>, docName: (n: MapNode) => string = () => ''): string {
  const ids = Object.keys(map.nodes), links = Object.values(map.links), one = (t: string) => t.replace(/\s+/g, ' ').trim() || 'Empty card';
  const count = (id: string) => links.filter((l) => l.a === id || l.b === id).length, other = (l: MapLink, id: string) => (l.a === id ? l.b : l.a);
  const under: Record<string, MapLink[]> = {}, seen = new Set<string>(), used = new Set<MapLink>(), tops: string[] = [];
  // Level by level, so everything sits as close to the top as its connections allow.
  const roots = ids.filter((id) => !links.some((l) => l.b === id)).sort((a, b) => count(b) - count(a));
  for (const top of [...roots, ...ids]) {
    if (seen.has(top)) continue;
    seen.add(top); tops.push(top);
    for (const queue = [top]; queue.length;) {
      const id = queue.shift()!;
      under[id] = links.filter((l) => { if ((l.a !== id && l.b !== id) || seen.has(other(l, id))) return false; seen.add(other(l, id)); used.add(l); queue.push(other(l, id)); return true; });
    }
  }
  const out = [map.title || 'Untitled map', ''];
  const write = (id: string, depth: number, why: string) => {
    const n = map.nodes[id], pad = '  '.repeat(depth);
    out.push(`${pad}- [${cardDone(n, byId) ? 'x' : ' '}] ${one(n.text)}${docName(n) && docName(n) !== n.text ? ` [${docName(n)}]` : ''}${why ? ` (${one(why)})` : ''}`);
    for (const l of links) if (l.a === id && !used.has(l)) out.push(`${pad}  Also connects to ${one(map.nodes[l.b].text)}${l.text ? `: ${one(l.text)}` : ''}`);
    for (const l of under[id]) write(other(l, id), depth + 1, l.text);
  };
  for (const id of tops) write(id, 0, '');
  return out.join('\n') + '\n';
}
