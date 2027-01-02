import { useState } from 'preact/hooks';
import { addDays, dayDiff, localDate, zoned } from '../../shared/time.ts';
import type { View } from './store.ts';
import { dateShort, dayName, dayShort } from './plan.ts';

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

export function Insights({ s }: { s: View }) {
  const [n, setN] = useState(7);
  const tz = s.settings.tz, start = addDays(s.today, 1 - n), days = Array.from({ length: n }, (_, i) => addDays(start, i));
  const done = s.tasks.filter((t) => t.done && t.doneAt).map((t) => ({ t, day: localDate(t.doneAt, tz) }));
  const inRange = done.filter((x) => x.day >= start && x.day <= s.today), before = done.filter((x) => x.day >= addDays(start, -n) && x.day < start).length;
  const perDay = days.map((d) => inRange.filter((x) => x.day === d).length);
  const dated = inRange.filter((x) => x.t.due), onTime = dated.filter(({ t }) => t.doneAt <= zoned(t.due, t.dueTime || '23:59', tz) + 59999).length;
  const kept = s.habits.map((h) => { const from = [start, localDate(h.created, tz)].sort()[1], span = dayDiff(s.today, from) + 1; return Math.min(1, Object.keys(h.log).filter((d) => d >= from && d <= s.today).length / Math.max(1, Math.round((h.goal / 7) * span))); });
  const lists = s.settings.lists.map((name, i) => ({ name, i, count: inRange.filter((x) => x.t.list === i).length })).filter((l) => l.count).sort((a, b) => b.count - a.count);
  return (
    <div class="insights">
      <div class="insights-head"><h2>How it's going</h2><div class="picks" role="group" aria-label="Period">{[7, 28].map((x) => <button key={x} aria-pressed={n === x} onClick={() => setN(x)}>Last {x} days</button>)}</div></div>
      <dl class="stats">
        <div><dt>Tasks finished</dt><dd>{inRange.length}</dd><p>{inRange.length === before ? `Same as the ${n} days before` : `${Math.abs(inRange.length - before)} ${inRange.length > before ? 'more' : 'fewer'} than the ${n} days before`}</p></div>
        <div><dt>Finished on time</dt><dd>{dated.length ? `${Math.round((onTime / dated.length) * 100)}%` : 'None due'}</dd><p>{dated.length ? `${onTime} of ${dated.length} with a due date` : 'No finished tasks had a due date'}</p></div>
        <div><dt>Habits kept</dt><dd>{kept.length ? `${Math.round((sum(kept) / kept.length) * 100)}%` : 'No habits'}</dd><p>{kept.length ? 'Of the days you aimed for' : 'Add one above'}</p></div>
      </dl>
      <div class="charts">
        <Bars title="Tasks finished each day" days={days} values={perDay} say={(v) => `${v} ${v === 1 ? 'task' : 'tasks'}`} />
        <section class="split"><h2>Finished by list</h2>
          {lists.map((l) => <div key={l.i} class={`l${l.i % 5}`}><span>{l.name}</span><div><i style={{ width: `${(l.count / lists[0].count) * 100}%` }} /></div><b>{l.count}</b></div>)}
          {!lists.length && <p class="empty">Finish a task and it's counted here.</p>}</section>
      </div>
      <details><summary>Show the numbers as a table</summary><table><thead><tr><th>Day</th><th>Tasks finished</th></tr></thead><tbody>{days.map((d, i) => <tr key={d}><td>{dayShort(d)}, {dateShort(d)}</td><td>{perDay[i]}</td></tr>)}</tbody></table></details>
    </div>
  );
}
