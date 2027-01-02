import type { Task } from '../../shared/types.ts';
import { addDays, localDate } from '../../shared/time.ts';
import { editHabit, editTask, say } from './store.ts';
import type { View } from './store.ts';
import { dateShort, layout, leftOver, load, relDay, spent } from './plan.ts';
import { ProjectRow } from './Projects.tsx';
import { TaskRow } from './Views.tsx';
import { Icon } from './Icon.tsx';

/** Where the day starts: what needs you now, and a way into everything else. */
export function Home({ s, open, toDay, toProject, toNote, toMap, toProgress }: { s: View; open: (t: Task) => void; toDay: () => void; toProject: (id: string) => void; toNote: (id: string) => void; toMap: (id: string) => void; toProgress: () => void }) {
  const week = layout(s.tasks, s.today, addDays(s.today, 7)), today = week.get(s.today)!.filter((i) => i.kind !== 'ghost'), left = today.filter((i) => !i.task.done), mins = load(today);
  const old = leftOver(s.tasks, s.today).sort((a, b) => (a.day || a.due).localeCompare(b.day || b.due));
  const seen = new Set(today.map((i) => i.task.id)), next = [...week].slice(1).flatMap(([, items]) => items.filter((i) => i.kind !== 'ghost' && !i.task.done && !seen.has(i.task.id) && seen.add(i.task.id))).slice(0, 5);
  const projects = s.projects.filter((p) => p.status === 0).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 5);
  const recent = [...s.notes.map((n) => ({ id: n.id, title: n.title || 'Untitled', at: n.updated, map: false })), ...s.maps.map((m) => ({ id: m.id, title: m.title || 'Untitled map', at: m.updated, map: true }))].sort((a, b) => b.at - a.at).slice(0, 5);
  const moveAll = () => {
    const undo = old.map((t) => ({ id: t.id, day: t.day }));
    old.forEach((t) => editTask(t.id, { day: s.today }));
    say(`Moved ${old.length} ${old.length === 1 ? 'task' : 'tasks'} to today`, 'Undo', () => undo.forEach((u) => editTask(u.id, { day: u.day })));
  };
  const day = (at: number) => { const d = localDate(at, s.settings.tz); return relDay(d, s.today) === 'today' ? 'today' : dateShort(d); };
  return (
    <div class="home">
      <div class="home-main">
        {old.length > 0 && <section><h2>Overdue and left over<button class="link" onClick={moveAll}>Move to today</button></h2>{old.slice(0, 8).map((t) => <TaskRow key={t.id} s={s} open={open} date item={{ task: t, kind: t.day ? 'plan' : 'due', time: '' }} />)}{old.length > 8 && <p class="hint">and {old.length - 8} more</p>}</section>}
        <section><h2>Today<span>{left.length ? `${left.length} to do${mins ? `, ${spent(mins)}` : ''}` : today.length ? 'All done' : ''}</span><button class="link" onClick={toDay}>Open day</button></h2>
          {today.map((i) => <TaskRow key={i.task.id + i.kind} s={s} open={open} item={i} tag />)}
          {!today.length && <p class="empty">Nothing planned for today.</p>}</section>
        {next.length > 0 && <section><h2>Coming up</h2>{next.map((i) => <TaskRow key={i.task.id + i.kind} s={s} open={open} date item={i} />)}</section>}
      </div>
      <div class="home-side">
        {s.habits.length > 0 && <section><h2>Habits<button class="link" onClick={toProgress}>See all</button></h2>
          <div class="home-habits">{s.habits.map((h) => <button key={h.id} class={`l${h.list % 5}`} role="checkbox" aria-checked={!!h.log[s.today]} onClick={() => editHabit(h.id, { mark: { [s.today]: !h.log[s.today] } })}><i class="tick"><Icon n="tick" /></i>{h.name}</button>)}</div></section>}
        <section><h2>Projects<button class="link" onClick={() => toProject('')}>See all</button></h2>{projects.map((p) => <ProjectRow key={p.id} p={p} s={s} open={() => toProject(p.id)} />)}{!projects.length && <p class="empty">Group tasks, notes and maps into a project.</p>}</section>
        {recent.length > 0 && <section><h2>Recent notes and maps</h2>{recent.map((r) => <button key={r.id} class="recent" onClick={() => (r.map ? toMap(r.id) : toNote(r.id))}><Icon n={r.map ? 'map' : 'notes'} /><span>{r.title}</span><small>{day(r.at)}</small></button>)}</section>}
      </div>
    </div>
  );
}
