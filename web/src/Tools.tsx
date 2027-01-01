import { useEffect, useRef, useState } from 'preact/hooks';
import type { Habit, Timer } from '../../shared/types.ts';
import { addDays, weekStartOf } from '../../shared/time.ts';
import { addHabit, demo, editHabit, pauseTimer, removeHabit, startTimer, stopTimer } from './store.ts';
import type { View } from './store.ts';
import { dateShort, dayName, dayNum, dayShort, spent, streak } from './plan.ts';
import { Icon } from './Icon.tsx';

/** Milliseconds left, or null when nothing is running. Re-renders each second. */
function useLeft(t: Timer | null): number | null {
  const [, tick] = useState(0);
  const running = !!t && !t.left;
  useEffect(() => { if (!running) return; const i = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(i); }, [running, t?.end]);
  if (!t) return null;
  const left = t.left || t.end - Date.now();
  // Offline, the server can't clear a finished session, so treat it as over.
  return left > -3000 ? Math.max(0, left) : null;
}
const face = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

let audio: AudioContext | undefined;
/** Browsers only allow sound after a click, so the start button opens it. */
const wakeSound = () => { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* no sound, no problem */ } };
function chime() {
  if (audio?.state !== 'running') return;
  [659.25, 880, 1108.73].forEach((hz, i) => {
    const o = audio!.createOscillator(), g = audio!.createGain(), at = audio!.currentTime + i * 0.17;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.16, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
    o.connect(g).connect(audio!.destination); o.start(at); o.stop(at + 1.4);
  });
}

/** Always mounted: keeps the time in the header and window title, and plays the chime. */
export function TimerChip({ s, show, go }: { s: View; show: boolean; go: () => void }) {
  const t = s.settings.timer, left = useLeft(t), rung = useRef(0);
  useEffect(() => { document.title = left ? `${face(left)} ${t!.rest ? 'Break' : 'Focus'} | OnTime` : 'OnTime'; });
  useEffect(() => { if (t && left === 0 && rung.current !== t.end) { rung.current = t.end; chime(); if (demo) stopTimer(); } }, [left === 0]);
  if (left === null || !show) return null;
  return <button class={`timer-chip ${t!.rest ? 'rest' : ''}`} onClick={go} aria-label={`${t!.rest ? 'Break' : 'Focus'}, ${face(left)} left`}><Icon n={t!.left ? 'pause' : 'tools'} />{face(left)}</button>;
}

function Focus({ s }: { s: View }) {
  const t = s.settings.timer, left = useLeft(t);
  const [mins, setMins] = useState(25), [task, setTask] = useState('');
  const open = s.tasks.filter((x) => !x.done), now = open.filter((x) => x.day === s.today || (x.due && x.due <= s.today)), rest = open.filter((x) => !now.includes(x));
  const on = left !== null, total = (on ? t!.mins : mins) * 60000, part = on ? left / total : 1;
  const start = (m: number, r = false) => { wakeSound(); startTimer(m, r, r ? '' : s.byId[task] ? task : ''); };
  const week = weekStartOf(s.today, s.settings.weekStart);
  const thisWeek = Object.entries(s.settings.focus).reduce((n, [d, m]) => n + (d >= week ? m : 0), 0);
  const doing = on && t!.task && s.byId[t!.task];
  return (
    <section class="focus" aria-label="Focus timer">
      <div class={`dial ${on && t!.rest ? 'rest' : ''}`}>
        <svg viewBox="0 0 200 200" aria-hidden="true">
          {Array.from({ length: 60 }, (_, i) => <line key={i} x1="100" x2="100" y1={i % 5 ? 21 : 18} y2="26" transform={`rotate(${i * 6} 100 100)`} class={i % 5 ? '' : 'big'} />)}
          <circle cx="100" cy="100" r="92" class="track" />
          <circle cx="100" cy="100" r="92" class="run" pathLength={1} stroke-dasharray={`${part} 1`} transform="rotate(-90 100 100)" />
        </svg>
        <div><strong role="timer">{face(on ? left : total)}</strong><span>{on ? (t!.left ? 'Paused' : t!.rest ? 'Break' : 'Focusing') : 'Ready'}</span></div>
      </div>
      {on ? <>
        {doing && <p class="doing">{doing.title}</p>}
        <div class="go"><button class="solid" onClick={() => { wakeSound(); pauseTimer(); }}>{t!.left ? 'Resume' : 'Pause'}</button><button class="quiet" onClick={stopTimer}>{t!.rest ? 'End break' : 'Finish early'}</button></div>
      </> : <>
        <div class="picks">{[15, 25, 50, 90].map((m) => <button key={m} aria-pressed={mins === m} onClick={() => setMins(m)}>{m} min</button>)}</div>
        <select aria-label="Task to focus on" value={s.byId[task] ? task : ''} onChange={(e) => setTask(e.currentTarget.value)}>
          <option value="">No particular task</option>
          {now.length > 0 && <optgroup label="Today">{now.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</optgroup>}
          {rest.length > 0 && <optgroup label="Other tasks">{rest.slice(0, 100).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</optgroup>}
        </select>
        <div class="go"><button class="solid" onClick={() => start(mins)}>Start focus</button><button class="quiet" onClick={() => start(5, true)}>Take a 5 min break</button></div>
      </>}
      <p class="hint">{thisWeek ? `${spent(s.settings.focus[s.today] || 0)} focused today, ${spent(thisWeek)} this week.` : 'Runs on all your devices, and tells you when time is up.'}</p>
    </section>
  );
}

const GOALS = [[7, 'Every day'], [6, '6 times a week'], [5, '5 times a week'], [4, '4 times a week'], [3, '3 times a week'], [2, 'Twice a week'], [1, 'Once a week']] as const;
const Goal = ({ value, set }: { value: number; set: (n: number) => void }) => <select aria-label="How often" value={value} onChange={(e) => set(+e.currentTarget.value)}>{GOALS.map(([n, w]) => <option key={n} value={n}>{w}</option>)}</select>;

function HabitRow({ h, s, days }: { h: Habit; s: View; days: string[] }) {
  const [edit, setEdit] = useState(false), [name, setName] = useState(h.name), [goal, setGoal] = useState(h.goal), [list, setList] = useState(h.list);
  const done = days.filter((d) => h.log[d]).length, run = streak(h, s.today, s.settings.weekStart);
  if (edit) return (
    <form class="habit-edit" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; editHabit(h.id, { name: name.trim(), goal, list }); setEdit(false); }}>
      <input value={name} maxLength={100} autofocus aria-label="Habit" onInput={(e) => setName(e.currentTarget.value)} /><Goal value={goal} set={setGoal} />
      <div class="picks">{s.settings.lists.slice(0, 5).map((l, i) => l && <button type="button" key={i} class={`pen l${i}`} aria-pressed={list === i} onClick={() => setList(i)}>{l}</button>)}</div>
      <div class="go"><button class="solid">Save</button><button type="button" class="quiet" onClick={() => setEdit(false)}>Cancel</button><span class="grow" /><button type="button" class="icon danger" aria-label={`Delete ${h.name}`} onClick={() => removeHabit(h)}><Icon n="trash" /></button></div>
    </form>);
  return (
    <div class={`habit l${h.list % 5}`}>
      <button class="habit-name" onClick={() => setEdit(true)} aria-label={`Edit ${h.name}`}><span>{h.name}</span><small>{done} of {h.goal} this week{run && `, ${run}`}</small></button>
      <div class="week-cells">{days.map((d) => <button key={d} role="checkbox" aria-checked={!!h.log[d]} disabled={d > s.today} class={d === s.today ? 'now' : ''} aria-label={`${h.name}, ${dayName(d)} ${dateShort(d)}`} onClick={() => editHabit(h.id, { mark: { [d]: !h.log[d] } })}><Icon n="tick" /></button>)}</div>
    </div>);
}

function Habits({ s }: { s: View }) {
  const [name, setName] = useState(''), [goal, setGoal] = useState(7);
  const [back, setBack] = useState(0);
  const w = addDays(weekStartOf(s.today, s.settings.weekStart), -7 * back), days = Array.from({ length: 7 }, (_, i) => addDays(w, i));
  return (
    <section class="habits" aria-label="Habits">
      <h2>Habits<span><button class="icon" aria-label="Earlier week" onClick={() => setBack(back + 1)}><Icon n="left" /></button><button class="icon" aria-label="Later week" disabled={!back} onClick={() => setBack(back - 1)}><Icon n="right" /></button></span></h2>
      {s.habits.length > 0 && <div class="habit heads" aria-hidden="true"><span>{dateShort(w)} – {dateShort(addDays(w, 6))}</span><div class="week-cells">{days.map((d) => <span key={d} class={d === s.today ? 'now' : ''}><small>{dayShort(d)}</small>{dayNum(d)}</span>)}</div></div>}
      {s.habits.map((h) => <HabitRow key={h.id} h={h} s={s} days={days} />)}
      {!s.habits.length && <p class="empty">Add something you want to do regularly, then tick it off each day.</p>}
      <form class="habit-add" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; addHabit({ name: name.trim(), goal, list: s.habits.length % 5 }); setName(''); }}>
        <input value={name} maxLength={100} placeholder="New habit, like “Read 20 minutes”" aria-label="New habit" enterkeyhint="done" onInput={(e) => setName(e.currentTarget.value)} /><Goal value={goal} set={setGoal} /><button class="solid" disabled={!name.trim()}>Add habit</button>
      </form>
    </section>
  );
}

export const Tools = ({ s }: { s: View }) => <div class="tools"><Focus s={s} /><Habits s={s} /></div>;
