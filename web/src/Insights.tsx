import { useState } from 'preact/hooks';
import type { Task } from '../../shared/types.ts';
import { addDays, dayDiff, localDate, zoned } from '../../shared/time.ts';
import type { View } from './store.ts';
import { dateShort, dayName, dayShort, isLate, spent } from './plan.ts';
import { TaskRow } from './Views.tsx';

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
const niceMax = (n: number) => { for (const x of [4, 8, 12, 20, 40, 60, 120, 180, 240, 360, 480, 720, 1440]) if (n <= x) return x; return n; };

function Bars({ title, days, values, say }: { title: string; days: string[]; values: number[]; say: (n: number) => string }) {
  const top = niceMax(Math.max(...values)), long = days.length > 7;
  return (
    <figure class="chart">
      <figcaption>{title}</figcaption>
      <div class="plot" role="group" aria-label={title}>
        <span class="rule-top">{say(top)}</span><span class="rule-mid" />
        {values.map((v, i) => <div class="hit" key={days[i]} tabIndex={0} role="img" aria-label={`${dayName(days[i])} ${dateShort(days[i])}: ${say(v)}`}>
          {v > 0 && <i style={{ height: `${(v / top) * 100}%` }} />}<span class={`tip ${i < values.length / 6 ? 'start' : i > (values.length * 5) / 6 ? 'end' : ''}`} aria-hidden="true"><b>{say(v)}</b>{dayName(days[i])}, {dateShort(days[i])}</span></div>)}
      </div>
      <div class="axis" aria-hidden="true">{days.map((d, i) => <span key={d}>{long ? ((days.length - 1 - i) % 7 === 0 ? dateShort(d) : '') : dayShort(d)}</span>)}</div>
    </figure>
  );
}

export function Insights({ s, open }: { s: View; open: (t: Task) => void }) {
  const [n, setN] = useState(7);
  const tz = s.settings.tz, start = addDays(s.today, 1 - n), days = Array.from({ length: n }, (_, i) => addDays(start, i));
  const done = s.tasks.filter((t) => t.done && t.doneAt).map((t) => ({ t, day: localDate(t.doneAt, tz) }));
  const inRange = done.filter((x) => x.day >= start && x.day <= s.today), before = done.filter((x) => x.day >= addDays(start, -n) && x.day < start).length;
  const perDay = days.map((d) => inRange.filter((x) => x.day === d).length), focus = days.map((d) => s.settings.focus[d] || 0);
  const focusBefore = sum(Array.from({ length: n }, (_, i) => s.settings.focus[addDays(start, i - n)] || 0));
  const dated = inRange.filter((x) => x.t.due), onTime = dated.filter(({ t }) => t.doneAt <= zoned(t.due, t.dueTime || '23:59', tz) + 59999).length;
  const kept = s.habits.map((h) => { const from = [start, localDate(h.created, tz)].sort()[1], span = dayDiff(s.today, from) + 1; return Math.min(1, Object.keys(h.log).filter((d) => d >= from && d <= s.today).length / Math.max(1, Math.round((h.goal / 7) * span))); });
  const lists = s.settings.lists.map((name, i) => ({ name, i, count: inRange.filter((x) => x.t.list === i).length })).filter((l) => l.count).sort((a, b) => b.count - a.count);
  const late = s.tasks.filter((t) => isLate(t, s.today)).sort((a, b) => a.due.localeCompare(b.due));
  const change = (now: number, was: number, f: (n: number) => string) => (now === was ? `Same as the ${n} days before` : `${f(Math.abs(now - was))} ${now > was ? 'more' : 'less'} than the ${n} days before`);
  const total = sum(focus);
  return (
    <div class="insights">
      <div class="picks" role="group" aria-label="Period">{[7, 28].map((x) => <button key={x} aria-pressed={n === x} onClick={() => setN(x)}>Last {x} days</button>)}</div>
      <dl class="stats">
        <div><dt>Tasks finished</dt><dd>{inRange.length}</dd><p>{inRange.length === before ? `Same as the ${n} days before` : `${Math.abs(inRange.length - before)} ${inRange.length > before ? 'more' : 'fewer'} than the ${n} days before`}</p></div>
        <div><dt>Focus time</dt><dd>{spent(total)}</dd><p>{change(total, focusBefore, spent)}</p></div>
        <div><dt>Finished on time</dt><dd>{dated.length ? `${Math.round((onTime / dated.length) * 100)}%` : 'None due'}</dd><p>{dated.length ? `${onTime} of ${dated.length} with a due date` : 'No finished tasks had a due date'}</p></div>
        <div><dt>Habits kept</dt><dd>{kept.length ? `${Math.round((sum(kept) / kept.length) * 100)}%` : 'No habits'}</dd><p>{kept.length ? 'Of the days you aimed for' : 'Add one under Focus'}</p></div>
      </dl>
      <div class="charts">
        <Bars title="Tasks finished each day" days={days} values={perDay} say={(v) => `${v} ${v === 1 ? 'task' : 'tasks'}`} />
        <Bars title="Focus time each day" days={days} values={focus} say={spent} />
      </div>
      <div class="charts">
        <section class="split"><h2>Finished by list</h2>
          {lists.map((l) => <div key={l.i} class={`l${l.i % 5}`}><span>{l.name}</span><div><i style={{ width: `${(l.count / lists[0].count) * 100}%` }} /></div><b>{l.count}</b></div>)}
          {!lists.length && <p class="empty">Finish a task and it's counted here.</p>}</section>
        <section class="split"><h2>Overdue</h2>{late.slice(0, 6).map((t) => <TaskRow key={t.id} s={s} open={open} date item={{ task: t, kind: 'due', time: '' }} />)}{!late.length && <p class="empty">Nothing is overdue.</p>}</section>
      </div>
      <details><summary>Show the numbers as a table</summary><table><thead><tr><th>Day</th><th>Tasks finished</th><th>Focus time</th></tr></thead><tbody>{days.map((d, i) => <tr key={d}><td>{dayShort(d)}, {dateShort(d)}</td><td>{perDay[i]}</td><td>{spent(focus[i])}</td></tr>)}</tbody></table></details>
    </div>
  );
}
