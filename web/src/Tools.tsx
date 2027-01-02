import { useState } from 'preact/hooks';
import type { Habit } from '../../shared/types.ts';
import { addDays, weekStartOf } from '../../shared/time.ts';
import { addHabit, editHabit, removeHabit } from './store.ts';
import type { View } from './store.ts';
import { dateShort, dayName, dayNum, dayShort, streak } from './plan.ts';
import { Pick } from './Fields.tsx';
import { Insights } from './Insights.tsx';
import { Icon } from './Icon.tsx';

const GOALS = [[7, 'Every day'], [6, '6 times a week'], [5, '5 times a week'], [4, '4 times a week'], [3, '3 times a week'], [2, 'Twice a week'], [1, 'Once a week']] as const;
const Goal = ({ value, set }: { value: number; set: (n: number) => void }) => <Pick label="How often" value={value} set={set} options={GOALS.map(([value, label]) => ({ value, label }))} />;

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

/** Habits and how things are going, on one page. */
export const Progress = ({ s }: { s: View }) => <div class="progress"><Habits s={s} /><Insights s={s} /></div>;
