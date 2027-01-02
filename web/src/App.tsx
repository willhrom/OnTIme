import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ANDROID_SHELL } from '../../shared/types.ts';
import type { Task, TaskPatch } from '../../shared/types.ts';
import { addDays, addMonths, weekStartOf } from '../../shared/time.ts';
import { addNote, addProject, addTask, demo, editTask, hush, say, short, state, useStore } from './store.ts';
import { androidShell, askNotify, autostart, desktop, keepPush, notifyAsked, notifyOn, startNative } from './native.ts';
import { clock, dateLong, dateShort, dayShort, layout, monthName, relDay, range, spent } from './plan.ts';
import { parseQuick } from './quickadd.ts';
import { DayView, MonthView, Side, TaskRow, WeekView } from './Views.tsx';
import { Editor, useModal } from './Editor.tsx';
import { SettingsPanel } from './Settings.tsx';
import { SignIn } from './SignIn.tsx';
import { Search } from './Search.tsx';
import type { Command } from './Search.tsx';
import { Progress } from './Tools.tsx';
import { Viewer } from './Files.tsx';
import { Home } from './Home.tsx';
import { Projects } from './Projects.tsx';
import { Board } from './Board.tsx';
import { Maps } from './Map.tsx';
import { Notes } from './Notes.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';

const TASKS = ['day', 'week', 'month', 'board', 'later'] as const;
const MODES = ['home', ...TASKS, 'projects', 'notes', 'map', 'progress'] as const;
export type Mode = (typeof MODES)[number];
const NAMES: Record<Mode, string> = { home: 'Home', day: 'Day', week: 'Week', month: 'Month', board: 'Board', later: 'No date', projects: 'Projects', notes: 'Notes', map: 'Map', progress: 'Progress' };
export type Draft = { id?: string } & TaskPatch;

function readHash(): { mode: Mode; date: string; task?: string } {
  const [, a, b] = location.hash.split('/');
  const today = state().today;
  if (a === 'task' && b) return { mode: 'home', date: today, task: decodeURIComponent(b) };
  const mode = MODES.find((m) => m === a) ?? 'home';
  return { mode, date: /^\d{4}-\d\d-\d\d$/.test(b || '') ? b : today };
}

export function App() {
  const s = useStore();
  const [at, setAt] = useState(readHash);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState(false), [finding, setFinding] = useState(false);
  const [adding, setAdding] = useState(false), [menu, setMenu] = useState(false);
  const quick = useRef<HTMLInputElement>(null);
  const pending = useRef<string | undefined>(at.task);
  const lastToday = useRef(s.today);

  const dir = useRef(''), calendar = useRef<Mode>('week');
  const [note, setNote] = useState(''), [project, setProject] = useState(''), [map, setMap] = useState('');
  const isCal = (TASKS as readonly string[]).includes(at.mode);
  if (isCal) calendar.current = at.mode;
  const steps = isCal && at.mode !== 'later' && at.mode !== 'board', adds = isCal || at.mode === 'home';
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
  const token = s.session?.token;
  useEffect(() => { if (token && !demo) keepPush().catch(() => {}); }, [token]);
  // A task opened from a notification may arrive a moment after the app does.
  useEffect(() => { if (pending.current && s.byId[pending.current]) openId(pending.current); }, [s.tasks]);
  useEffect(() => { if (lastToday.current !== s.today) { if (at.date === lastToday.current) go(at.mode, s.today); lastToday.current = s.today; } }, [s.today]);

  const step = (n: number) => go(at.mode, at.mode === 'month' ? addMonths(at.date, n) : addDays(at.date, at.mode === 'week' ? 7 * n : n));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) { e.preventDefault(); setFinding(true); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const run = ({ '/': () => setFinding(true), h: () => go('home'), p: () => go('projects'), b: () => go('board'), i: () => go('progress'), n: () => (quick.current?.offsetParent ? quick.current.focus() : adds ? setAdding(true) : setDraft({ title: '' })), t: () => go(steps ? at.mode : 'day', s.today), d: () => go('day'), w: () => go('week'), m: () => go('month'), ArrowLeft: () => steps && step(-1), ArrowRight: () => steps && step(1) } as Record<string, () => void>)[e.key];
      if (run) { e.preventDefault(); run(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (!s.session) return <><SignIn /><Toasts /></>;

  const w = weekStartOf(at.date, s.settings.weekStart);
  const title = at.mode === 'home' ? dateLong(s.today) : at.mode === 'day' ? dateLong(at.date) : at.mode === 'month' ? monthName(at.date) : !steps ? NAMES[at.mode] : `${dateShort(w)} – ${dateShort(addDays(w, 6))}`;
  const end = addDays(w, 6), mon = (d: string) => monthName(d).slice(0, 3);
  // Phones have room for less: the days themselves are on the screen right below.
  const brief = at.mode === 'home' ? `${dayShort(s.today)}, ${dateShort(s.today)}` : at.mode === 'day' ? `${dayShort(at.date)}, ${dateShort(at.date)}` : at.mode === 'week' ? (w.slice(0, 7) === end.slice(0, 7) ? monthName(w) : `${mon(w)} – ${mon(end)}`) : title;
  const here = at.mode === 'month' ? at.date === s.today : at.mode === 'week' ? s.today >= w && s.today <= end : at.date === s.today;
  const place = (id: string, day: string, time?: string) => {
    const t = s.byId[id];
    if (!t || (t.day === day && (time === undefined || t.time === time))) return;
    const old = { day: t.day, time: t.time };
    editTask(id, { day, ...(day ? (time === undefined ? {} : { time }) : { time: '' }) });
    say(day ? `Moved “${short(t.title)}” to ${relDay(day, s.today)}${time ? ` at ${clock(time)}` : ''}` : `“${short(t.title)}” has no date now`, 'Undo', () => editTask(id, old));
  };
  const common = { s, open, place, go, create: setDraft };
  const toNote = (id: string) => { setNote(id); go('notes'); }, toMap = (id: string) => { setMap(id); go('map'); }, toProject = (id: string) => { setProject(id); go('projects'); };
  const newNote = () => toNote(addNote());
  const commands: Command[] = [
    { name: 'New task', icon: 'plus', keys: 'N', run: () => setDraft({ title: '' }) },
    { name: 'New note', icon: 'notes', words: 'write page', run: newNote },
    { name: 'New project', icon: 'folder', run: () => toProject(addProject()) },
    { name: 'Go home', icon: 'home', keys: 'H', words: 'start overview', run: () => go('home') },
    { name: 'Go to today', icon: 'day', keys: 'D', run: () => go('day', s.today) },
    { name: 'Go to week', icon: 'week', keys: 'W', run: () => go('week') }, { name: 'Go to month', icon: 'month', keys: 'M', run: () => go('month') },
    { name: 'Go to board', icon: 'board', keys: 'B', words: 'kanban', run: () => go('board') }, { name: 'Go to projects', icon: 'folder', keys: 'P', run: () => toProject('') }, { name: 'Go to notes', icon: 'notes', run: () => go('notes') }, { name: 'Go to map', icon: 'map', words: 'mind map connections diagram ideas', run: () => go('map') },
    { name: 'Go to progress', icon: 'progress', keys: 'I', words: 'habits insights stats review report', run: () => go('progress') },
    { name: 'Open settings', icon: 'gear', words: 'preferences notifications account theme dark', run: () => setSettings(true) },
  ];
  const tabs: [Mode, string, IconName][] = [['home', 'Home', 'home'], [calendar.current, 'Tasks', 'tasks'], ['projects', 'Projects', 'folder'], ['notes', 'Notes', 'notes'], ['map', 'Map', 'map'], ['progress', 'Progress', 'progress']];
  const nav = (cls: string) => <nav class={cls} aria-label="Main">{tabs.map(([m, name, icon]) => (
    <button key={name} aria-current={(name === 'Tasks' ? isCal : at.mode === m) ? 'page' : undefined} onClick={() => { setMenu(false); if (m === at.mode) { setProject(''); setNote(''); } go(m); }} title={name}><Icon n={icon} /><span>{name}</span></button>))}</nav>;

  return (
    <div class="shell">
      <aside class="side">
        <p class="side-brand"><img src="./icon.svg" alt="" /><span>OnTime</span></p>
        {nav('nav')}
        <div class="side-more">{isCal && <Side {...common} date={at.date} mode={at.mode} />}</div>
        <button class="side-foot" onClick={() => setSettings(true)} title="Settings"><Icon n="gear" /><span>Settings</span></button>
      </aside>
      <main>
        <header class="bar">
          <button class="icon bar-menu" onClick={() => setMenu(true)} aria-label="Menu" aria-haspopup="dialog"><Icon n="menu" /></button>
          <h1><span class="full">{title}</span><span class="brief">{brief}</span></h1>
          <div class="bar-tools">
            {s.status === 'offline' && <span class="offline" title="Your changes are saved here and sync when you reconnect.">Offline{s.waiting ? `, ${s.waiting} to sync` : ''}</span>}
            {steps && <div class={`step ${here ? 'here' : ''}`}>
              <button class="icon" onClick={() => step(-1)} aria-label={`Previous ${at.mode}`}><Icon n="left" /></button>
              <button class="quiet" onClick={() => go(at.mode, s.today)}>Today</button>
              <button class="icon" onClick={() => step(1)} aria-label={`Next ${at.mode}`}><Icon n="right" /></button>
            </div>}
            <button class="find" onClick={() => setFinding(true)} aria-label="Search or run a command"><Icon n="search" /><span>Search</span><kbd>/</kbd></button>
          </div>
        </header>
        {demo && <p class="demo-note">You're looking around with sample tasks. Nothing here is saved. <a href="./">Sign in to start your own</a></p>}
        {!demo && s.settings.pushReminders && <AskNotify />}
        {adds && <div class={`under-bar ${isCal ? '' : 'home-bar'}`}>
          <QuickAdd input={quick} day={at.mode === 'day' ? at.date : at.mode === 'home' ? s.today : ''} onMore={setDraft} />
          {isCal && <nav class="modes" aria-label="Tasks view">{TASKS.map((m) => <button key={m} class={m === 'later' ? 'narrow-only' : ''} aria-current={at.mode === m ? 'page' : undefined} onClick={() => go(m)}>{NAMES[m]}</button>)}</nav>}
        </div>}
        <div class={`stage ${dir.current}`} key={at.mode + (at.mode === 'day' ? at.date : at.mode === 'week' ? w : at.mode === 'month' ? at.date.slice(0, 7) : '')}>
          {at.mode === 'home' && <Home s={s} open={open} toDay={() => go('day', s.today)} toProject={toProject} toNote={toNote} toMap={toMap} toProgress={() => go('progress')} />}
          {at.mode === 'projects' && <Projects s={s} picked={project} pick={setProject} open={open} create={setDraft} openNote={toNote} openMap={toMap} />}
          {at.mode === 'day' && <DayView {...common} date={at.date} />}
          {at.mode === 'week' && <WeekView {...common} start={w} days={layout(s.tasks, w, addDays(w, 6))} />}
          {at.mode === 'month' && <MonthView {...common} date={at.date} />}
          {at.mode === 'board' && <Board s={s} open={open} create={setDraft} />}
          {at.mode === 'notes' && <Notes s={s} picked={note} pick={setNote} />}
          {at.mode === 'map' && <Maps s={s} open={open} id={map} setId={setMap} openNote={toNote} />}
          {at.mode === 'progress' && <Progress s={s} />}
          {at.mode === 'later' && <div class="later">
            {s.tasks.filter((t) => !t.day && !t.due && !t.done).sort((a, b) => b.priority - a.priority || b.created - a.created).map((t) => <TaskRow key={t.id} s={s} open={open} item={{ task: t, kind: 'plan', time: '' }} />)}
            {!s.tasks.some((t) => !t.day && !t.due && !t.done) && <p class="empty">Tasks you add without a date wait here until you pick a day.</p>}
          </div>}
        </div>
        {adds && <button class="fab" aria-label="Add a task" onClick={() => setAdding(true)}><Icon n="plus" /></button>}
      </main>
      {draft && <Editor draft={draft} close={() => setDraft(null)} />}
      <Viewer />
      {menu && <Drawer close={() => setMenu(false)}>{nav('nav')}<button class="side-foot" onClick={() => { setMenu(false); setSettings(true); }}><Icon n="gear" /><span>Settings</span></button></Drawer>}
      {adding && <Adder day={at.mode === 'day' || at.mode === 'month' ? at.date : at.mode === 'home' ? s.today : ''} close={() => setAdding(false)} onMore={(d) => { setAdding(false); setDraft(d); }} />}
      {finding && <Search s={s} commands={commands} close={() => setFinding(false)} open={(t) => { setFinding(false); open(t); }} openNote={(id) => { setFinding(false); toNote(id); }} openProject={(id) => { setFinding(false); toProject(id); }} add={(title) => { setFinding(false); setDraft(parseQuick(title, s.today, s.settings.lists)); }} />}
      {settings && <SettingsPanel close={() => setSettings(false)} />}
      <Toasts />
    </div>
  );
}

/** Offers notifications once on every device, since each one has to allow them for itself. */
function AskNotify() {
  const [ask, setAsk] = useState<'' | 'off' | 'install-first'>(''), [busy, setBusy] = useState(false);
  useEffect(() => { askNotify().then(setAsk).catch(() => {}); }, []);
  if (!ask) return null;
  const done = () => { notifyAsked(); setAsk(''); };
  const on = async () => {
    setBusy(true);
    try {
      const n = await notifyOn();
      if (n === 'on' && desktop) await autostart.set(true).catch(() => {});
      if (n === 'on') { done(); say('Reminders are on.'); }
      else if (n === 'blocked') { done(); say('Notifications are blocked. Allow them for OnTime in your device or browser settings.'); }
    } catch (e) { say(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return <div class="ask-notify" role="region" aria-label="Notifications"><Icon n="bell" />
    <p>{ask === 'install-first' ? 'For reminders on this device, tap Share, then Add to Home Screen, and open OnTime from there.' : desktop ? 'Turn on reminders here? OnTime will also open at login.' : 'Turn on reminders for this device?'}</p>
    <div><button class="quiet" onClick={done}>{ask === 'off' ? 'Not now' : 'Got it'}</button>{ask === 'off' && <button class="solid" disabled={busy} onClick={on}>Turn on</button>}</div></div>;
}

/** The side menu on phones. Closes on a tap outside, the back button, or a swipe to the left. */
function Drawer({ close, children }: { close: () => void; children: preact.ComponentChildren }) {
  const box = useRef<HTMLDialogElement>(null), x0 = useRef(0);
  useModal(box);
  return <dialog ref={box} class="drawer" aria-label="Menu" onCancel={(e) => { e.preventDefault(); close(); }} onMouseDown={(e) => { if (e.target === box.current) close(); }}
    onTouchStart={(e) => { x0.current = e.touches[0].clientX; }} onTouchEnd={(e) => { if (e.changedTouches[0].clientX - x0.current < -50) close(); }}>
    <div><p class="side-brand"><img src="./icon.svg" alt="" /><span>OnTime</span></p>{children}</div></dialog>;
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
    if (read.day !== day || !day) say(`Added “${short(read.title)}”${read.day ? ` for ${relDay(read.day, s.today)}` : read.due ? `, due ${relDay(read.due, s.today)}` : ' with no date'}`);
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
