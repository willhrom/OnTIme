import { useState } from 'preact/hooks';
import type { Task } from '../../shared/types.ts';
import type { Draft } from './App.tsx';
import { editTask, setDone } from './store.ts';
import type { View } from './store.ts';
import { TaskRow } from './Views.tsx';
import { Icon } from './Icon.tsx';

type Lane = 'todo' | 'doing' | 'done';
const WEEK = 7 * 864e5;

export function Board({ s, open, create }: { s: View; open: (t: Task) => void; create: (d: Draft) => void }) {
  const [list, setList] = useState(-1), [over, setOver] = useState<Lane | ''>('');
  const mine = s.tasks.filter((t) => list < 0 || t.list === list);
  const when = (t: Task) => [t.day, t.due].filter(Boolean).sort()[0] || '9999';
  const byDate = (a: Task, b: Task) => when(a).localeCompare(when(b)) || b.priority - a.priority || a.created - b.created;
  const lanes: { id: Lane; name: string; tasks: Task[]; empty: string }[] = [
    { id: 'todo', name: 'To do', tasks: mine.filter((t) => !t.done && !t.doing).sort(byDate), empty: 'Nothing waiting.' },
    { id: 'doing', name: 'Doing', tasks: mine.filter((t) => !t.done && t.doing).sort(byDate), empty: 'Drag a task here when you start it.' },
    { id: 'done', name: 'Done this week', tasks: mine.filter((t) => t.done && t.doneAt > Date.now() - WEEK).sort((a, b) => b.doneAt - a.doneAt), empty: 'Finished tasks show up here.' },
  ];
  const move = (id: string, to: Lane) => {
    const t = s.byId[id];
    if (!t) return;
    if (to === 'done') { if (!t.done) setDone(t, true); return; }
    if (t.done) setDone(t, false);
    if (t.doing !== (to === 'doing') || t.done) editTask(id, { doing: to === 'doing' });
  };
  return (
    <div class="board-wrap">
      <div class="picks filter" role="group" aria-label="Filter by list"><button aria-pressed={list < 0} onClick={() => setList(-1)}>All lists</button>{s.settings.lists.slice(0, 5).map((l, i) => l && <button key={i} class={`pen l${i}`} aria-pressed={list === i} onClick={() => setList(i)}>{l}</button>)}</div>
      <div class="board">{lanes.map((l) => (
        <section key={l.id} class={`lane ${over === l.id ? 'over' : ''}`} aria-label={l.name}
          onDragOver={(e) => { if (e.dataTransfer?.types.includes('text/ontime')) { e.preventDefault(); setOver(l.id); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(''); }}
          onDrop={(e) => { e.preventDefault(); setOver(''); move(e.dataTransfer!.getData('text/ontime'), l.id); }}>
          <h2>{l.name}<span>{l.tasks.length}</span>{l.id !== 'done' && <button class="icon" aria-label={`Add a task to ${l.name}`} onClick={() => create({ title: '', list: Math.max(0, list), doing: l.id === 'doing' })}><Icon n="plus" /></button>}</h2>
          <div class="cards">{l.tasks.slice(0, 100).map((t) => (
            <div class="card" key={t.id}><TaskRow s={s} open={open} date item={{ task: t, kind: t.day || !t.due ? 'plan' : 'due', time: t.time }} />
              {l.id !== 'done' && <button class="icon next" title={l.id === 'todo' ? 'Start' : 'Finish'} aria-label={`${l.id === 'todo' ? 'Start' : 'Finish'} ${t.title}`} onClick={() => move(t.id, l.id === 'todo' ? 'doing' : 'done')}><Icon n="arrow" /></button>}</div>))}
            {!l.tasks.length && <p class="empty">{l.empty}</p>}</div>
        </section>))}</div>
    </div>
  );
}
