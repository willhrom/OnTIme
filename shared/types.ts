/** Bump when the Android shell itself changes, so older installs offer the new APK. */
export const ANDROID_SHELL = 1;

export type Repeat = '' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface Step { text: string; done: boolean }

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

/** Ties tasks, notes and maps together. Each of those holds the project's id. */
export interface Project { id: string; title: string; about: string; color: number; /** 0 active, 1 on hold, 2 finished. */ status: number; due: string; links: { name: string; url: string }[]; created: number; updated: number }
export type ProjectPatch = Partial<Omit<Project, 'id'>>;
export const mergeProject = (id: string, old: Project | undefined, patch: ProjectPatch): Project => ({ title: '', about: '', color: 1, status: 0, due: '', links: [], created: 0, updated: 0, ...old, ...patch, id });

/** A stored file's label. Its bytes are kept apart, in pieces of FILE_PART, and fetched only when opened. */
export interface StoredFile { id: string; name: string; size: number; project: string; created: number; updated: number }
export type FilePatch = Partial<Pick<StoredFile, 'name' | 'project' | 'updated'>>;
// Cloudflare's free plan stores 5 GB. Stopping at 4 keeps room for everything else, so files can never block a task from saving.
export const FILE_PART = 1 << 20, FILE_MAX = 25 * FILE_PART, FILES_TOTAL = 4096 * FILE_PART;

export interface Note { id: string; title: string; body: string; /** A project's id, or ''. */ project: string; pinned: boolean; created: number; updated: number }
export type NotePatch = Partial<Omit<Note, 'id'>>;
export const mergeNote = (id: string, old: Note | undefined, patch: NotePatch): Note => ({ title: '', body: '', project: '', pinned: false, created: 0, updated: 0, ...old, ...patch, id });

/** A mind map: cards on a canvas and the connections between them. */
export interface MapNode { x: number; y: number; text: string; color: number; done: boolean; /** The task made from it, or ''. Then the task's tick is the card's tick. */ task: string; /** An attached document, like `note:id` or `file:id`, or ''. */ doc: string }
export interface MapLink { a: string; b: string; text: string }
export interface MindMap { id: string; title: string; project: string; created: number; updated: number; nodes: Record<string, MapNode>; links: Record<string, MapLink> }
/** Cards and connections change one by one, so two devices can work on the same map. Null removes one. */
export type MapPatch = Partial<Pick<MindMap, 'title' | 'project' | 'created' | 'updated'>> & { nodes?: Record<string, Partial<MapNode> | null>; links?: Record<string, Partial<MapLink> | null> };
const NODE: MapNode = { x: 0, y: 0, text: '', color: 0, done: false, task: '', doc: '' }, LINK: MapLink = { a: '', b: '', text: '' };
export const MAP_NODES = 300, MAP_LINKS = 600;

export function mergeMap(id: string, old: MindMap | undefined, patch: MapPatch): MindMap {
  const { nodes: cards, links: lines, ...rest } = patch;
  const next: MindMap = { title: '', project: '', created: 0, updated: 0, ...old, ...rest, id, nodes: { ...old?.nodes }, links: { ...old?.links } };
  for (const [k, p] of Object.entries(cards ?? {})) {
    if (p === null) delete next.nodes[k];
    // Only a full card creates one, so a late move can't bring back a card another device deleted.
    else if (next.nodes[k] || (p.text !== undefined && p.x !== undefined && Object.keys(next.nodes).length < MAP_NODES)) next.nodes[k] = { ...(next.nodes[k] ?? NODE), ...p };
  }
  for (const [k, p] of Object.entries(lines ?? {})) {
    if (p === null) delete next.links[k];
    else if (next.links[k] || (p.a && p.b && Object.keys(next.links).length < MAP_LINKS)) next.links[k] = { ...(next.links[k] ?? LINK), ...p };
  }
  for (const [k, l] of Object.entries(next.links)) if (!next.nodes[l.a] || !next.nodes[l.b]) delete next.links[k];
  return next;
}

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
  /** A project's id, or ''. */
  project: string;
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
  /** The start (day and time) it was moved back to To do from, so that start doesn't move it to Doing again. */
  hold: string;
  /** The day of the month a monthly or yearly task belongs to, so the 31st comes back after February. 0 when unused. */
  monthDay: number;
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
};

export const EMPTY_TASK: Omit<Task, 'id'> = {
  title: '', notes: '', place: '', people: '', link: '', day: '', time: '', due: '', dueTime: '',
  priority: 0, project: '', list: 0, repeat: '', remind: [], steps: [], color: 0, mins: 0, doing: false, hold: '', monthDay: 0, done: false, doneAt: 0, created: 0,
};

export type TaskPatch = Partial<Omit<Task, 'id'>>;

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
  | { id: string; kind: 'map'; key: string; patch: MapPatch | null }
  | { id: string; kind: 'project'; key: string; patch: ProjectPatch | null }
  | { id: string; kind: 'file'; key: string; patch: FilePatch | null }
  | { id: string; kind: 'settings'; patch: Partial<Settings> };

export interface SyncRequest { since: number; ops: Op[]; noticesAfter?: number }
export interface Notice { id: number; at: number; title: string; body: string; taskId: string }
export interface SyncResponse {
  rev: number;
  /** true when the client must drop its copy and take this as the full set. */
  full: boolean;
  tasks: Task[];
  habits: Habit[];
  notes: Note[];
  maps: MindMap[];
  projects: Project[];
  files: StoredFile[];
  gone: string[];
  settings: Settings | null;
  rejected: string[];
  notices: Notice[];
  lastNotice: number;
}
export interface SessionInfo {
  id: string; label: string; created: number; seen: number; current: boolean; push: boolean;
}
