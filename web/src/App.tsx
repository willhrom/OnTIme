import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ANDROID_SHELL } from '../../shared/types.ts';
import type { Task, TaskPatch } from '../../shared/types.ts';
import { addDays, addMonths, weekStartOf } from '../../shared/time.ts';
import { addNote, addTask, demo, editTask, hush, say, short, startTimer, state, useStore } from './store.ts';
import { androidShell, startNative } from './native.ts';
import { clock, dateLong, dateShort, dayShort, layout, monthName, relDay, range, spent } from './plan.ts';
import { parseQuick } from './quickadd.ts';
import { DayView, MonthView, Side, TaskRow, WeekView } from './Views.tsx';
import { Editor, useModal } from './Editor.tsx';
import { SettingsPanel } from './Settings.tsx';
import { SignIn } from './SignIn.tsx';
import { Search } from './Search.tsx';
import type { Command } from './Search.tsx';
import { TimerChip, Tools } from './Tools.tsx';
import { Board } from './Board.tsx';
import { Notes } from './Notes.tsx';
import { Insights } from './Insights.tsx';
import { Icon } from './Icon.tsx';

const CALENDAR = ['day', 'week', 'month', 'later'] as const;
const MODES = [...CALENDAR, 'board', 'notes', 'tools', 'insights'] as const;
export type Mode = (typeof MODES)[number];
const NAMES: Record<Mode, string> = { day: 'Day', week: 'Week', month: 'Month', later: 'Unscheduled', board: 'Board', notes: 'Notes', tools: 'Focus', insights: 'Insights' };
export type Draft = { id?: string } & TaskPatch;

function readHash(): { mode: Mode; date: string; task?: string } {
  const [, a, b] = location.hash.split('/');
  const today = state().today;
  if (a === 'task' && b) return { mode: 'week', date: today, task: decodeURIComponent(b) };
  const mode = MODES.find((m) => m === a) ?? (innerWidth < 760 ? 'day' : 'week');
  return { mode, date: /^\d{4}-\d\d-\d\d$/.test(b || '') ? b : today };
}

export function App() {
  const s = useStore();
  const [at, setAt] = useState(readHash);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState(false), [finding, setFinding] = useState(false);
  const [adding, setAdding] = useState(false);
  const quick = useRef<HTMLInputElement>(null);
  const pending = useRef<string | undefined>(at.task);
  const lastToday = useRef(s.today);

  const dir = useRef(''), calendar = useRef<Mode>('week');
  const [note, setNote] = useState('');
  const isCal = (CALENDAR as readonly string[]).includes(at.mode);
  if (isCal) calendar.current = at.mode;
  const go = (mode: Mode, date = at.date) => { dir.current = mode === at.mode ? (date > at.date ? 'fwd' : date < at.date ? 'back' : '') : ''; setAt({ mode, date }); history.replaceState(null, '', `#/${mode}/${date}`); };
  const open = (t: Task) => setDraft({ ...t });
  const openId = (id: string) => { const t = state().byId[id]; if (t) { open(t); pending.current = undefined; } else pending.current = id; };

  useEffect(() => {
    startNative(openId);
    if (androidShell && androidShell < ANDROID_SHELL) say('A new version of the Android app is available.', 'Download', () => window.open(`https://github.com/${__REPO__}/releases/latest`), true);
    const onHash = () => { const h = readHash(); if (h.task) openId(h.task); else setAt(h); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  // A task opened from a notification may arrive a moment after the app does.
  useEffect(() => { if (pending.current && s.byId[pending.current]) openId(pending.current); }, [s.tasks]);
  useEffect(() => { if (lastToday.current !== s.today) { if (at.date === lastToday.current) go(at.mode, s.today); lastToday.current = s.today; } }, [s.today]);

  const step = (n: number) => go(at.mode, at.mode === 'month' ? addMonths(at.date, n) : addDays(at.date, at.mode === 'week' ? 7 * n : n));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) { e.preventDefault(); setFinding(true); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const run = ({ '/': () => setFinding(true), f: () => go('tools'), b: () => go('board'), i: () => go('insights'), n: () => (quick.current?.offsetParent ? quick.current.focus() : isCal ? setAdding(true) : setDraft({ title: '' })), t: () => go(at.mode, s.today), d: () => go('day'), w: () => go('week'), m: () => go('month'), ArrowLeft: () => isCal && step(-1), ArrowRight: () => isCal && step(1) } as Record<string, () => void>)[e.key];
      if (run) { e.preventDefault(); run(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (!s.session) return <><SignIn /><Toasts /></>;

  const w = weekStartOf(at.date, s.settings.weekStart);
  const title = at.mode === 'day' ? dateLong(at.date) : at.mode === 'month' ? monthName(at.date) : at.mode === 'later' ? 'Unscheduled' : at.mode === 'tools' ? 'Focus and habits' : !isCal ? NAMES[at.mode] : `${dateShort(w)} – ${dateShort(addDays(w, 6))}`;
  const end = addDays(w, 6), mon = (d: string) => monthName(d).slice(0, 3);
  // Phones have room for less: the days themselves are on the screen right below.
  const brief = at.mode === 'day' ? `${dayShort(at.date)}, ${dateShort(at.date)}` : at.mode === 'week' ? (w.slice(0, 7) === end.slice(0, 7) ? monthName(w) : `${mon(w)} – ${mon(end)}`) : at.mode === 'later' ? 'No date' : title;
  const here = at.mode === 'month' ? at.date === s.today : at.mode === 'week' ? s.today >= w && s.today <= end : at.date === s.today;
  const place = (id: string, day: string, time?: string) => {
    const t = s.byId[id];
    if (!t || (t.day === day && (time === undefined || t.time === time))) return;
    const old = { day: t.day, time: t.time };
    editTask(id, { day, ...(day ? (time === undefined ? {} : { time }) : { time: '' }) });
    say(day ? `Moved “${short(t.title)}” to ${relDay(day, s.today)}${time ? ` at ${clock(time)}` : ''}` : `“${short(t.title)}” is unscheduled`, 'Undo', () => editTask(id, old));
  };
  const common = { s, open, place, go, create: setDraft };
  const newNote = () => { setNote(addNote()); go('notes'); };
  const focus = (mins: number, rest = false, id = '') => { startTimer(mins, rest, id); go('tools'); };
  const commands: Command[] = [
    { name: 'New task', icon: 'plus', keys: 'N', run: () => setDraft({ title: '' }) },
    { name: 'New note', icon: 'notes', words: 'write page', run: newNote },
    ...(s.settings.timer ? [] : [{ name: 'Start 25 minutes of focus', icon: 'tools', words: 'timer pomodoro', run: () => focus(25) }, { name: 'Take a 5 minute break', icon: 'tools', words: 'timer rest', run: () => focus(5, true) }] as Command[]),
    { name: 'Go to today', icon: 'day', keys: 'D', run: () => go('day', s.today) },
    { name: 'Go to week', icon: 'week', keys: 'W', run: () => go('week') }, { name: 'Go to month', icon: 'month', keys: 'M', run: () => go('month') },
    { name: 'Go to board', icon: 'board', keys: 'B', words: 'kanban', run: () => go('board') }, { name: 'Go to notes', icon: 'notes', run: () => go('notes') },
    { name: 'Go to focus and habits', icon: 'tools', keys: 'F', run: () => go('tools') }, { name: 'Go to insights', icon: 'insights', keys: 'I', words: 'stats review report', run: () => go('insights') },
    { name: 'Open settings', icon: 'gear', words: 'preferences notifications account theme dark', run: () => setSettings(true) },
  ];
  const tabs: [Mode, string, 'week' | 'board' | 'notes' | 'tools' | 'insights'][] = [[calendar.current, 'Calendar', 'week'], ['board', 'Board', 'board'], ['notes', 'Notes', 'notes'], ['tools', 'Focus', 'tools'], ['insights', 'Insights', 'insights']];
  const nav = (cls: string) => <nav class={cls} aria-label="Main">{tabs.map(([m, name, icon]) => (
    <button key={name} aria-current={(name === 'Calendar' ? isCal : at.mode === m) ? 'page' : undefined} onClick={() => go(m)} title={name}><Icon n={icon} /><span>{name}</span></button>))}</nav>;

  return (
    <div class="shell">
      <aside class="side">
        <p class="side-brand"><img src="./icon.svg" alt="" /><span>OnTime</span></p>
        {nav('nav')}
        <div class="side-more"><Side {...common} date={at.date} mode={at.mode} /></div>
        <button class="side-foot" onClick={() => setSettings(true)} title="Settings"><Icon n="gear" /><span>Settings</span></button>
      </aside>
      <main>
        <header class="bar">
          <h1><span class="full">{title}</span><span class="brief">{brief}</span></h1>
          <div class="bar-tools">
            {s.status === 'offline' && <span class="offline" title="Your changes are saved here and sync when you reconnect.">Offline{s.waiting ? `, ${s.waiting} to sync` : ''}</span>}
            <TimerChip s={s} show={at.mode !== 'tools'} go={() => go('tools')} />
            {isCal && at.mode !== 'later' && <div class={`step ${here ? 'here' : ''}`}>
              <button class="icon" onClick={() => step(-1)} aria-label={`Previous ${at.mode}`}><Icon n="left" /></button>
              <button class="quiet" onClick={() => go(at.mode, s.today)}>Today</button>
              <button class="icon" onClick={() => step(1)} aria-label={`Next ${at.mode}`}><Icon n="right" /></button>
            </div>}
            <button class="find" onClick={() => setFinding(true)} aria-label="Search or run a command"><Icon n="search" /><span>Search</span><kbd>/</kbd></button>
            <button class="icon bar-gear" onClick={() => setSettings(true)} aria-label="Settings"><Icon n="gear" /></button>
          </div>
        </header>
        {demo && <p class="demo-note">You're looking around with sample tasks. Nothing here is saved. <a href="./">Sign in to start your own</a></p>}
        {isCal && <div class="under-bar">
          <QuickAdd input={quick} day={at.mode === 'day' ? at.date : ''} onMore={setDraft} />
          <nav class="modes" aria-label="Calendar view">{CALENDAR.map((m) => <button key={m} class={m === 'later' ? 'narrow-only' : ''} aria-current={at.mode === m ? 'page' : undefined} onClick={() => go(m)}>{m === 'later' ? 'No date' : NAMES[m]}</button>)}</nav>
        </div>}
        <div class={`stage ${dir.current}`} key={at.mode + (at.mode === 'day' ? at.date : at.mode === 'week' ? w : at.mode === 'month' ? at.date.slice(0, 7) : '')}>
          {at.mode === 'day' && <DayView {...common} date={at.date} />}
          {at.mode === 'week' && <WeekView {...common} start={w} days={layout(s.tasks, w, addDays(w, 6))} />}
          {at.mode === 'month' && <MonthView {...common} date={at.date} />}
          {at.mode === 'board' && <Board s={s} open={open} create={setDraft} />}
          {at.mode === 'notes' && <Notes s={s} picked={note} pick={setNote} />}
          {at.mode === 'tools' && <Tools s={s} />}
          {at.mode === 'insights' && <Insights s={s} open={open} />}
          {at.mode === 'later' && <div class="later">
            {s.tasks.filter((t) => !t.day && !t.due && !t.done).sort((a, b) => b.priority - a.priority || b.created - a.created).map((t) => <TaskRow key={t.id} s={s} open={open} item={{ task: t, kind: 'plan', time: '' }} />)}
            {!s.tasks.some((t) => !t.day && !t.due && !t.done) && <p class="empty">Tasks you add without a date wait here until you pick a day.</p>}
          </div>}
        </div>
        {isCal && <button class="fab" aria-label="Add a task" onClick={() => setAdding(true)}><Icon n="plus" /></button>}
        {nav('tabs')}
      </main>
      {draft && <Editor draft={draft} close={() => setDraft(null)} focus={(id) => focus(25, false, id)} />}
      {adding && <Adder day={at.mode === 'day' || at.mode === 'month' ? at.date : ''} close={() => setAdding(false)} onMore={(d) => { setAdding(false); setDraft(d); }} />}
      {finding && <Search s={s} commands={commands} close={() => setFinding(false)} open={(t) => { setFinding(false); open(t); }} openNote={(id) => { setFinding(false); setNote(id); go('notes'); }} add={(title) => { setFinding(false); setDraft(parseQuick(title, s.today, s.settings.lists)); }} />}
      {settings && <SettingsPanel close={() => setSettings(false)} />}
      <Toasts />
    </div>
  );
}

/** Adding a task on a phone: the same box as on a computer, over the page with room to show what it understood. */
function Adder({ day, close, onMore }: { day: string; close: () => void; onMore: (d: Draft) => void }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  useModal(box);
  useEffect(() => input.current?.focus(), []);
  return <dialog ref={box} class="finder adder" aria-label="Add a task" onCancel={(e) => { e.preventDefault(); close(); }} onMouseDown={(e) => { if (e.target === box.current) close(); }}><QuickAdd input={input} day={day} onMore={onMore} done={close} /></dialog>;
}

function QuickAdd({ input, day, onMore, done }: { input: preact.RefObject<HTMLInputElement | null>; day: string; onMore: (d: Draft) => void; done?: () => void }) {
  const s = useStore();
  const [text, setText] = useState('');
  const read = useMemo(() => {
    const p = parseQuick(text, s.today, s.settings.lists);
    if (day && !p.day) p.day = day;
    if (p.day || p.due) p.remind = s.settings.defaultRemind;
    return p;
  }, [text, day, s.today, s.settings]);
  const add = (e: Event) => {
    e.preventDefault();
    if (!read.title) return;
    addTask(read);
    setText(''); done?.();
    if (read.day !== day || !day) say(`Added “${short(read.title)}”${read.day ? ` for ${relDay(read.day, s.today)}` : read.due ? `, due ${relDay(read.due, s.today)}` : ' to Unscheduled'}`);
  };
  return (
    <form class="quick" onSubmit={add}>
      {!done && <Icon n="plus" />}
      <input ref={input} value={text} maxLength={500} onInput={(e) => setText(e.currentTarget.value)} aria-label="Add a task" placeholder={done ? 'What needs doing?' : 'Add a task, like “Send invoice tomorrow 3pm due Friday”'} enterkeyhint="done" autocomplete="off" />
      {done && !text.trim() && <span class="heard">Add when it is, like “Lunch tomorrow 12pm to 1pm”</span>}
      {(done || text.trim()) && <>
        {text.trim() && <span class="heard" aria-live="polite">{describe(read, s.today, s.settings.lists)}</span>}
        <button type="button" class="quiet" onClick={() => { onMore(read); setText(''); }}>{done ? 'More options' : 'Details'}</button>
        <button class="solid" disabled={!read.title}>Add</button>
      </>}
    </form>
  );
}
function describe(p: TaskPatch, today: string, lists: string[]) {
  const time = (t?: string) => (t ? ` at ${clock(t)}` : '');
  return [p.day ? `On ${relDay(p.day, today)}${p.time && p.mins ? `, ${range(p.time, p.mins)}` : time(p.time)}` : p.due ? '' : 'No date', p.due && `due ${relDay(p.due, today)}${time(p.dueTime)}`, p.mins && !p.time && spent(p.mins), p.repeat && 'repeats', p.list !== undefined && lists[p.list], p.priority && 'important'].filter(Boolean).join(', ');
}

function Toasts() {
  const { toasts } = useStore();
  return <div class="toasts" role="status">{toasts.map((t) => (
    <div class="toast" key={t.id}><span>{t.text}</span>
      {t.action && <button onClick={() => { hush(t.id); t.run?.(); }}>{t.action}</button>}
      {t.sticky && <button class="x" aria-label="Dismiss" onClick={() => hush(t.id)}><Icon n="x" /></button>}
    </div>))}</div>;
}
