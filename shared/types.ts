/** Bump when the Android shell itself changes, so older installs offer the new APK. */
export const ANDROID_SHELL = 1;

export type Repeat = '' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface Step { text: string; done: boolean }

/** A running or paused focus session. It is a setting, so every device shows the same clock. */
export interface Timer {
  end: number;
  mins: number;
  rest: boolean;
  task: string;
  /** Milliseconds left while paused, otherwise 0. */
  left: number;
}

export interface Habit {
  id: string;
  name: string;
  list: number;
  /** Times a week, 1 to 7. */
  goal: number;
  created: number;
  /** Days it was done, as YYYY-MM-DD keys. */
  log: Record<string, 1>;
}
/** `mark` ticks or unticks single days, so two devices never overwrite each other's days. */
export type HabitPatch = Partial<Pick<Habit, 'name' | 'list' | 'goal' | 'created'>> & { mark?: Record<string, boolean> };

export interface Note { id: string; title: string; body: string; pinned: boolean; created: number; updated: number }
export type NotePatch = Partial<Omit<Note, 'id'>>;
export const mergeNote = (id: string, old: Note | undefined, patch: NotePatch): Note => ({ title: '', body: '', pinned: false, created: 0, updated: 0, ...old, ...patch, id });

export function mergeHabit(id: string, old: Habit | undefined, patch: HabitPatch): Habit {
  const { mark, ...rest } = patch;
  const next: Habit = { name: '', list: 0, goal: 7, created: 0, log: {}, ...old, ...rest, id };
  if (mark) {
    const log = { ...next.log };
    for (const [d, on] of Object.entries(mark)) if (on) log[d] = 1; else delete log[d];
    next.log = Object.fromEntries(Object.entries(log).sort(([a], [b]) => a.localeCompare(b)).slice(-500));
  }
  return next;
}

/** In the order of the --l0, --l1… colours. The first five belong to the lists. */
export const COLORS = ['Blue', 'Orange', 'Teal', 'Purple', 'Pink', 'Green', 'Red', 'Gray', 'Gold'];

export interface Task {
  id: string;
  title: string;
  notes: string;
  /** Where it is, who it is with, and a web page for it. Free text. */
  place: string;
  people: string;
  link: string;
  /** The day it is planned for, YYYY-MM-DD, or '' when unscheduled. */
  day: string;
  /** Start time on that day, HH:MM, or ''. */
  time: string;
  /** Deadline date and optional time. */
  due: string;
  dueTime: string;
  priority: 0 | 1;
  /** Index into Settings.lists. */
  list: number;
  repeat: Repeat;
  /** Minutes before the anchor (deadline if there is one, otherwise planned day). */
  remind: number[];
  steps: Step[];
  /** 0 follows the list's colour; 1 and up pick one of COLORS. */
  color: number;
  /** How long it takes in minutes, or 0. */
  mins: number;
  /** In progress, for the board. */
  doing: boolean;
  /** The day of the month a monthly or yearly task belongs to, so the 31st comes back after February. 0 when unused. */
  monthDay: number;
  /** Minutes focused on it. Counted by the server. */
  focus: number;
  done: boolean;
  doneAt: number;
  created: number;
}

export interface Settings {
  tz: string;
  /** Reminder time used for tasks that have a date but no clock time. */
  morning: string;
  weekStart: 0 | 1;
  lists: string[];
  emailReminders: boolean;
  pushReminders: boolean;
  /** Daily summary email. */
  digest: boolean;
  digestTime: string;
  /** Reminders pre-selected on new dated tasks. */
  defaultRemind: number[];
  /** Ask for an emailed code when signing in on a new device. */
  twoStep: boolean;
  timer: Timer | null;
  /** Minutes focused per day. Counted by the server. */
  focus: Record<string, number>;
}

export const DEFAULT_SETTINGS: Settings = {
  tz: 'UTC',
  morning: '09:00',
  weekStart: 1,
  lists: ['Personal', 'Work', 'Home', 'Errands', 'Health'],
  emailReminders: true,
  pushReminders: true,
  digest: false,
  digestTime: '07:00',
  defaultRemind: [0],
  twoStep: true,
  timer: null,
  focus: {},
};

export const EMPTY_TASK: Omit<Task, 'id'> = {
  title: '', notes: '', place: '', people: '', link: '', day: '', time: '', due: '', dueTime: '',
  priority: 0, list: 0, repeat: '', remind: [], steps: [], color: 0, mins: 0, doing: false, monthDay: 0, focus: 0, done: false, doneAt: 0, created: 0,
};

export type TaskPatch = Partial<Omit<Task, 'id' | 'focus'>>;

/** A link that is safe to open: web addresses only, with or without https. Anything else gives ''. */
export function webLink(s: string): string {
  s = (s ?? '').trim();
  if (!s || /\s/.test(s)) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s) ? s : `https://${s}`);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}

/** One change. `id` makes resends harmless; patch null deletes. */
export type Op =
  | { id: string; kind: 'task'; key: string; patch: TaskPatch | null }
  | { id: string; kind: 'habit'; key: string; patch: HabitPatch | null }
  | { id: string; kind: 'note'; key: string; patch: NotePatch | null }
  | { id: string; kind: 'settings'; patch: Partial<Omit<Settings, 'focus'>> };

export interface SyncRequest { since: number; ops: Op[]; noticesAfter?: number }
export interface Notice { id: number; at: number; title: string; body: string; taskId: string }
export interface SyncResponse {
  rev: number;
  /** true when the client must drop its copy and take this as the full set. */
  full: boolean;
  tasks: Task[];
  habits: Habit[];
  notes: Note[];
  gone: string[];
  settings: Settings | null;
  rejected: string[];
  notices: Notice[];
  lastNotice: number;
}
export interface SessionInfo {
  id: string; label: string; created: number; seen: number; current: boolean; push: boolean;
}
