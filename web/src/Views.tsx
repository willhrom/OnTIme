import { useEffect, useRef, useState } from 'preact/hooks';
import type { Task } from '../../shared/types.ts';
import { addDays, addMonths, localTime, weekStartOf, weekday } from '../../shared/time.ts';
import type { Draft, Mode } from './App.tsx';
import { addTask, editHabit, editTask, say, setDone } from './store.ts';
import type { View } from './store.ts';
import { clock, dateShort, dayName, dayNum, dayShort, isLate, layout, leftOver, monthName, relDay, spent } from './plan.ts';
import type { Item } from './plan.ts';
import { parseQuick } from './quickadd.ts';
import { Icon } from './Icon.tsx';

interface Common { s: View; open: (t: Task) => void; place: (id: string, day: string, time?: string) => void; go: (m: Mode, date?: string) => void; create: (d: Draft) => void }

const tone = (d: string) => (weekday(d) === 0 ? 'sun' : weekday(d) === 6 ? 'sat' : '');

/** Lets a day accept a dragged task. */
function drop(place: Common['place'], day: string) {
  const over = (e: DragEvent, on: boolean) => (e.currentTarget as HTMLElement).classList.toggle('over', on);
  return {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer?.types.includes('text/ontime')) { e.preventDefault(); over(e, true); } },
    onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) over(e, false); },
    onDrop: (e: DragEvent) => { e.preventDefault(); over(e, false); const id = e.dataTransfer?.getData('text/ontime'); if (id) place(id, day); },
  };
}

export function TaskRow({ s, item, open, date }: { s: View; item: Item; open: (t: Task) => void; date?: boolean }) {
  const { task: t, kind, time } = item;
  const late = isLate(t, s.today);
  const showDue = t.due && kind !== 'due' && t.due !== t.day;
  return (
    <div class={`task ${kind} ${t.done ? 'done' : ''} l${t.list % 5}`} draggable={kind !== 'ghost'}
      onDragStart={(e) => { e.dataTransfer!.setData('text/ontime', t.id); e.dataTransfer!.effectAllowed = 'move'; }}>
      {kind === 'ghost' ? <span class="tick" aria-hidden="true"><Icon n="repeat" /></span>
        : <button class="tick" role="checkbox" aria-checked={t.done} aria-label={`Done: ${t.title}`} onClick={() => setDone(t, !t.done)}><Icon n="tick" /></button>}
      <button class="what" onClick={() => open(t)}>
        <span class="title">{t.priority > 0 && <b class="bang" aria-label="Important">!</b>}{t.title}</span>
        <span class="sub">
          {time && <span class="time">{clock(time)}</span>}
          {date && t.day && kind !== 'due' && <span>{relDay(t.day, s.today)}</span>}
          {kind === 'due' && <span class={`flag ${late ? 'late' : ''}`}><Icon n="flag" />{date ? `due ${relDay(t.due, s.today)}${t.dueTime ? ' ' + clock(t.dueTime) : ''}` : 'due'}</span>}
          {showDue && <span class={`flag ${late ? 'late' : ''}`}><Icon n="flag" />due {relDay(t.due, s.today)}</span>}
          {kind === 'plan' && t.due && t.due === t.day && <span class={`flag ${late ? 'late' : ''}`}><Icon n="flag" />due</span>}
          {t.repeat && kind !== 'ghost' && <Icon n="repeat" />}
          {t.remind.length > 0 && !t.done && kind !== 'ghost' && <Icon n="bell" />}
          {t.mins > 0 && kind !== 'due' && <span>{spent(t.mins)}</span>}
          {t.steps?.length > 0 && <span class="flag"><Icon n="list" />{t.steps.filter((x) => x.done).length}/{t.steps.length}</span>}
          {t.notes && <Icon n="note" />}
        </span>
      </button>
    </div>
  );
}

function AddLine({ s, day, time = '' }: { s: View; day: string; time?: string }) {
  const [text, setText] = useState('');
  return <form class="addline" onSubmit={(e) => {
    e.preventDefault();
    const p = parseQuick(text, s.today, s.settings.lists);
    if (!p.title) return;
    addTask({ remind: s.settings.defaultRemind, ...p, day: p.day && p.day !== s.today ? p.day : day, time: p.time || time });
    setText('');
  }}><input value={text} maxLength={500} onInput={(e) => setText(e.currentTarget.value)} placeholder="Add" aria-label={`Add a task on ${dayName(day)} ${dateShort(day)}`} enterkeyhint="done" autocomplete="off" /></form>;
}

/** Estimated minutes still to do. */
const load = (items: Item[]) => items.reduce((n, i) => n + (i.kind === 'plan' && !i.task.done ? i.task.mins || 0 : 0), 0);

export function WeekView({ s, days, open, place, go }: Common & { start: string; days: Map<string, Item[]> }) {
  const box = useRef<HTMLDivElement>(null);
  const first = [...days.keys()][0];
  // On a phone the week is one long list, so start at today.
  useEffect(() => { if (innerWidth < 760) box.current?.querySelector('.today')?.scrollIntoView({ block: 'start' }); }, [first]);
  return (
    <div class="week" ref={box}>
      {[...days].map(([d, items]) => (
        <section key={d} class={`col ${tone(d)} ${d === s.today ? 'today' : ''} ${d < s.today ? 'past' : ''}`} {...drop(place, d)}>
          <button class="date" onClick={() => go('day', d)} aria-label={`Open ${dayName(d)} ${dateShort(d)}`}>
            <span class="num">{dayNum(d)}</span><span class="name">{dayShort(d)}</span>{load(items) > 0 && <span class="load">{spent(load(items))}</span>}
          </button>
          <div class="lines">
            {items.map((i) => <TaskRow key={i.task.id + i.kind} s={s} item={i} open={open} />)}
            <AddLine s={s} day={d} />
          </div>
        </section>
      ))}
    </div>
  );
}

const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Puts overlapping blocks side by side. */
function columns(items: Item[]) {
  const blocks = items.map((item) => { const start = toMin(item.time); return { item, start, end: start + Math.max(30, item.kind === 'due' ? 30 : item.task.mins || 30), col: 0, of: 1 }; }).sort((a, b) => a.start - b.start || b.end - a.end);
  for (let i = 0; i < blocks.length;) {
    const group = [blocks[i]], ends = [blocks[i].end];
    let until = blocks[i].end, j = i + 1;
    for (; j < blocks.length && blocks[j].start < until; j++) {
      const free = ends.findIndex((e) => e <= blocks[j].start), col = free < 0 ? ends.length : free;
      blocks[j].col = col; ends[col] = blocks[j].end; until = Math.max(until, blocks[j].end); group.push(blocks[j]);
    }
    for (const g of group) g.of = ends.length;
    i = j;
  }
  return blocks;
}

function TimeGrid({ s, date, items, open, place, create }: Pick<Common, 's' | 'open' | 'place' | 'create'> & { date: string; items: Item[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(localTime(Date.now(), s.settings.tz)), [ghost, setGhost] = useState<number | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(localTime(Date.now(), s.settings.tz)), 30000); return () => clearInterval(t); }, [s.settings.tz]);
  // Open the day where you are in it.
  useEffect(() => { const p = box.current?.closest('.grid-scroll'); if (p && date === s.today && innerWidth > 760) p.scrollTop = Math.max(0, toMin(now) - from * 60 - 180) * PX; }, [date]);
  const blocks = columns(items), PX = 56 / 60, px = (minutes: number) => `${minutes * PX}px`;
  const from = Math.min(7, ...blocks.map((b) => Math.floor(b.start / 60)), date === s.today ? +now.slice(0, 2) : 24), to = Math.min(24, Math.max(21, ...blocks.map((b) => Math.ceil(b.end / 60)), date === s.today ? +now.slice(0, 2) + 1 : 0));
  const at = (e: MouseEvent) => Math.max(from * 60, Math.min(to * 60 - 15, from * 60 + Math.floor((e.clientY - box.current!.getBoundingClientRect().top) / PX / 15) * 15));
  const add = (m: number) => create({ title: '', day: date, time: toTime(m), mins: 30, remind: s.settings.defaultRemind });
  return (
    <div class="grid" style={{ height: px((to - from) * 60) }}>
      <div class="grid-hours">{Array.from({ length: to - from }, (_, i) => <button key={i} style={{ top: px(i * 60) }} onClick={() => add((from + i) * 60)} aria-label={`Add a task at ${clock(toTime((from + i) * 60))}`}>{clock(toTime((from + i) * 60))}</button>)}</div>
      <div class="grid-body" ref={box} onClick={(e) => { if (e.target === box.current) add(at(e)); }}
        onDragOver={(e) => { if (e.dataTransfer?.types.includes('text/ontime')) { e.preventDefault(); e.stopPropagation(); setGhost(at(e)); } }} onDragLeave={(e) => { if (!box.current!.contains(e.relatedTarget as Node)) setGhost(null); }}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setGhost(null); const id = e.dataTransfer?.getData('text/ontime'); if (id) place(id, date, toTime(at(e))); }}>
        {Array.from({ length: to - from }, (_, i) => <i key={i} style={{ top: px(i * 60) }} />)}
        {ghost !== null && <div class="grid-ghost" style={{ top: px(ghost - from * 60) }}>{clock(toTime(ghost))}</div>}
        {blocks.map(({ item, start, end, col, of }) => (
          <div key={item.task.id + item.kind} class={`slot ${end - start < 60 ? 'small' : ''}`} style={{ top: px(start - from * 60), height: `calc(${px(end - start)} - 3px)`, left: `calc(${(col / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 6px)` }}><TaskRow s={s} item={item} open={open} /></div>))}
        {date === s.today && <div class="now-line" style={{ top: px(toMin(now) - from * 60) }} />}
      </div>
    </div>
  );
}

export function DayView({ s, date, open, place, go, create }: Common & { date: string }) {
  const items = layout(s.tasks, date, date).get(date)!;
  const timed = items.filter((i) => i.time), loose = items.filter((i) => !i.time);
  const old = date === s.today ? leftOver(s.tasks, s.today).sort((a, b) => (a.day || a.due).localeCompare(b.day || b.due)) : [];
  const real = items.filter((i) => i.kind !== 'ghost'), left = real.filter((i) => !i.task.done).length, mins = load(items);
  const moveAll = () => {
    const undo = old.map((t) => ({ id: t.id, day: t.day }));
    old.forEach((t) => editTask(t.id, { day: s.today }));
    say(`Moved ${old.length} ${old.length === 1 ? 'task' : 'tasks'} to today`, 'Undo', () => undo.forEach((u) => editTask(u.id, { day: u.day })));
  };
  return (
    <div class="day">
      <div class="day-lists" {...drop(place, date)}>
        <div class="big"><p>{relDay(date, s.today) === 'today' ? 'Today' : dayName(date)}<span>{left ? `${left} to do${mins ? `, ${spent(mins)} planned` : ''}` : real.length ? 'All done' : 'Nothing planned'}</span></p>
          {real.length > 0 && <div class="meter" role="img" aria-label={`${real.length - left} of ${real.length} done`}><i style={{ width: `${((real.length - left) / real.length) * 100}%` }} /></div>}</div>
        {old.length > 0 && <section><h2>Left over<button class="quiet" onClick={moveAll}>Move all to today</button></h2>
          {old.map((t) => <TaskRow key={t.id} s={s} open={open} date item={{ task: t, kind: t.day ? 'plan' : 'due', time: '' }} />)}</section>}
        <section><h2>Any time</h2>{loose.map((i) => <TaskRow key={i.task.id + i.kind} s={s} item={i} open={open} />)}<AddLine s={s} day={date} /></section>
        {s.habits.length > 0 && date <= s.today && <section><h2>Habits<button class="quiet" onClick={() => go('tools')}>See the week</button></h2>
          {s.habits.map((h) => <div class={`task l${h.list % 5} ${h.log[date] ? 'done' : ''}`} key={h.id}>
            <button class="tick" role="checkbox" aria-checked={!!h.log[date]} aria-label={`Done: ${h.name}`} onClick={() => editHabit(h.id, { mark: { [date]: !h.log[date] } })}><Icon n="tick" /></button>
            <span class="what"><span class="title">{h.name}</span></span></div>)}</section>}
      </div>
      <div class="grid-scroll"><TimeGrid s={s} date={date} items={timed} open={open} place={place} create={create} /></div>
    </div>
  );
}

export function MonthView({ s, date, open, place, go }: Common & { date: string }) {
  const first = date.slice(0, 8) + '01', from = weekStartOf(first, s.settings.weekStart);
  const lastDay = addDays(addMonths(first, 1), -1);
  const weeks = weekStartOf(lastDay, s.settings.weekStart) >= addDays(from, 35) ? 6 : weekStartOf(lastDay, s.settings.weekStart) >= addDays(from, 28) ? 5 : 4;
  const days = layout(s.tasks, from, addDays(from, weeks * 7 - 1));
  const picked = days.get(date) ?? [];
  return (
    <>
      <div class="month">
        {[...days.keys()].slice(0, 7).map((d) => <div class={`dow ${tone(d)}`} key={d}>{dayShort(d)}</div>)}
        {[...days].map(([d, items]) => (
          <div key={d} class={`cell ${tone(d)} ${d === s.today ? 'today' : ''} ${d.slice(0, 7) !== date.slice(0, 7) ? 'out' : ''} ${d === date ? 'picked' : ''}`} {...drop(place, d)}>
            <button class="num" onClick={() => go(innerWidth < 760 ? 'month' : 'day', d)} aria-label={`${dayName(d)} ${dateShort(d)}, ${items.length} tasks`}>{dayNum(d)}</button>
            <div class="chips">
              {items.slice(0, items.length > 4 ? 3 : 4).map((i) => <button key={i.task.id + i.kind} draggable={i.kind !== 'ghost'} onDragStart={(e) => e.dataTransfer!.setData('text/ontime', i.task.id)}
                class={`chip ${i.kind} l${i.task.list % 5} ${i.task.done ? 'done' : ''}`} onClick={() => open(i.task)}>{i.kind === 'due' && <Icon n="flag" />}{i.time && <span>{clock(i.time)}</span>}{i.task.title}</button>)}
              {items.length > 4 && <button class="more" onClick={() => go('day', d)}>{items.length - 3} more</button>}
            </div>
          </div>))}
      </div>
      <section class="picked-day"><h2>{dayName(date)}, {dateShort(date)}<button class="quiet" onClick={() => go('day', date)}>Open day</button></h2>
        {picked.map((i) => <TaskRow key={i.task.id + i.kind} s={s} item={i} open={open} />)}<AddLine s={s} day={date} /></section>
    </>
  );
}

export function Side({ s, date, mode, open, place, go }: Common & { date: string; mode: Mode }) {
  const [month, setMonth] = useState(date.slice(0, 8) + '01');
  useEffect(() => setMonth(date.slice(0, 8) + '01'), [date]);
  const from = weekStartOf(month, s.settings.weekStart), days = layout(s.tasks, from, addDays(from, 41));
  const week = weekStartOf(date, s.settings.weekStart);
  const later = s.tasks.filter((t) => !t.day && !t.due && !t.done).sort((a, b) => b.priority - a.priority || b.created - a.created);
  const due = s.tasks.filter((t) => t.due && !t.done && t.due <= addDays(s.today, 14)).sort((a, b) => (a.due + a.dueTime).localeCompare(b.due + b.dueTime));
  return (
    <>
      <div class="mini">
        <div class="mini-head"><strong>{monthName(month)}</strong>
          <button class="icon" aria-label="Earlier month" onClick={() => setMonth(addMonths(month, -1))}><Icon n="left" /></button>
          <button class="icon" aria-label="Later month" onClick={() => setMonth(addMonths(month, 1))}><Icon n="right" /></button></div>
        <div class="mini-grid">
          {[...days.keys()].slice(0, 7).map((d) => <span key={d} class={tone(d)}>{dayShort(d).slice(0, 2)}</span>)}
          {[...days].map(([d, items]) => <button key={d} onClick={() => go(mode === 'day' || mode === 'month' ? mode : 'week', d)} aria-label={`${dayName(d)} ${dateShort(d)}`}
            class={`${tone(d)} ${d === s.today ? 'today' : ''} ${d.slice(0, 7) !== month.slice(0, 7) ? 'out' : ''} ${mode === 'week' && d >= week && d <= addDays(week, 6) ? 'inweek' : ''} ${mode !== 'week' && d === date ? 'inweek' : ''} ${items.some((i) => !i.task.done) ? 'has' : ''}`}>{dayNum(d)}</button>)}
        </div>
      </div>
      <section><h2>Due soon</h2>
        {due.slice(0, 4).map((t) => <TaskRow key={t.id} s={s} open={open} date item={{ task: t, kind: 'due', time: '' }} />)}
        {!due.length && <p class="empty">Nothing due in the next two weeks.</p>}</section>
      <section class="unscheduled" {...drop(place, '')}><h2>Unscheduled</h2>
        {later.map((t) => <TaskRow key={t.id} s={s} open={open} item={{ task: t, kind: 'plan', time: '' }} />)}
        {!later.length && <p class="empty">Tasks without a date wait here. Drag one onto a day to plan it.</p>}</section>
    </>
  );
}
