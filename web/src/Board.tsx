import { useEffect, useRef, useState } from 'preact/hooks';
import type { Task } from '../../shared/types.ts';
import type { Draft } from './App.tsx';
import { editTask, setDone } from './store.ts';
import type { View } from './store.ts';
import { Pick } from './Fields.tsx';
import { tint } from './Projects.tsx';
import { asDoing, isDoing } from './plan.ts';
import { TaskRow, useNow } from './Views.tsx';
import { Icon } from './Icon.tsx';

type Lane = 'todo' | 'doing' | 'done';
const WEEK = 7 * 864e5;

export function Board({ s, open, create }: { s: View; open: (t: Task) => void; create: (d: Draft) => void }) {
  const [list, setList] = useState(-1), [project, setProject] = useState(''), [over, setOver] = useState<Lane | ''>(''), [held, setHeld] = useState('');
  const now = useNow(s);
  const wrap = useRef<HTMLDivElement>(null), drop = useRef<(id: string, to: Lane) => void>(() => {});
  const mine = s.tasks.filter((t) => (list < 0 || t.list === list) && (!project || t.project === project));
  const when = (t: Task) => [t.day, t.due].filter(Boolean).sort()[0] || '9999';
  const byDate = (a: Task, b: Task) => when(a).localeCompare(when(b)) || b.priority - a.priority || a.created - b.created;
  const lanes: { id: Lane; name: string; tasks: Task[]; empty: string }[] = [
    { id: 'todo', name: 'To do', tasks: mine.filter((t) => !t.done && !isDoing(t, s.today, now)).sort(byDate), empty: 'Nothing waiting.' },
    { id: 'doing', name: 'Doing', tasks: mine.filter((t) => isDoing(t, s.today, now)).sort(byDate), empty: 'Tasks move here when their start time comes, or drag one in.' },
    { id: 'done', name: 'Done this week', tasks: mine.filter((t) => t.done && t.doneAt > Date.now() - WEEK).sort((a, b) => b.doneAt - a.doneAt), empty: 'Finished tasks show up here.' },
  ];
  const move = (id: string, to: Lane) => {
    const t = s.byId[id];
    if (!t) return;
    if (to === 'done') { if (!t.done) setDone(t, true); return; }
    if (t.done) setDone(t, false);
    if (isDoing({ ...t, done: false }, s.today, now) !== (to === 'doing') || t.done) editTask(id, asDoing(t, to === 'doing'));
  };
  drop.current = move;
  useEffect(() => cardDrag(wrap.current!, { held: setHeld, over: setOver, drop: (id, to) => drop.current(id, to) }), []);
  return (
    <div class="board-wrap" ref={wrap}>
      <div class="picks filter" role="group" aria-label="Filter by list"><button aria-pressed={list < 0} onClick={() => setList(-1)}>All lists</button>{s.settings.lists.slice(0, 5).map((l, i) => l && <button key={i} class={`pen l${i}`} aria-pressed={list === i} onClick={() => setList(i)}>{l}</button>)}{s.projects.length > 0 && <Pick plain label="Filter by project" value={project} set={setProject} options={[{ value: '', label: 'All projects' }, ...s.projects.map((p) => ({ value: p.id, label: p.title || 'Untitled project', dot: tint(p) }))]} />}</div>
      <div class="board">{lanes.map((l) => (
        <section key={l.id} class={`lane ${over === l.id ? 'over' : ''}`} aria-label={l.name} data-lane={l.id}>
          <h2>{l.name}<span>{l.tasks.length}</span>{l.id !== 'done' && <button class="icon" aria-label={`Add a task to ${l.name}`} onClick={() => create({ title: '', project, list: Math.max(0, list), doing: l.id === 'doing' })}><Icon n="plus" /></button>}</h2>
          <div class="cards">{l.tasks.slice(0, 100).map((t) => (
            <div class={`card ${held === t.id ? 'held' : ''}`} key={t.id} data-card={t.id}><TaskRow still s={s} open={open} date item={{ task: t, kind: t.day || !t.due ? 'plan' : 'due', time: t.time }} />
              {l.id !== 'done' && <button class="icon next" title={l.id === 'todo' ? 'Start' : 'Finish'} aria-label={`${l.id === 'todo' ? 'Start' : 'Finish'} ${t.title}`} onClick={() => move(t.id, l.id === 'todo' ? 'doing' : 'done')}><Icon n="arrow" /></button>}</div>))}
            {!l.tasks.length && <p class="empty">{l.empty}</p>}</div>
        </section>))}</div>
      {held && <div class="drop-bar" aria-hidden="true">{lanes.map((l) => <span key={l.id} data-lane={l.id} class={over === l.id ? 'over' : ''}>{l.id === 'done' ? 'Done' : l.name}</span>)}</div>}
    </div>
  );
}

/**
 * Dragging cards with a mouse, finger or pen. The browser's own drag and drop hardly works by touch.
 * A mouse drags at once. A finger holds a moment first, so a swipe still scrolls.
 */
function cardDrag(root: HTMLElement, on: { held: (id: string) => void; over: (l: Lane | '') => void; drop: (id: string, to: Lane) => void }) {
  let card: HTMLElement | null = null, ghost: HTMLElement | null = null, pointer = -1, x0 = 0, y0 = 0, dx = 0, dy = 0, lane: Lane | '' = '', finger = false, hold: ReturnType<typeof setTimeout> | undefined;
  const lift = () => {
    const r = card!.getBoundingClientRect();
    // Held by finger, the card floats above it, so you can see where it will land.
    dx = x0 - r.left; dy = finger ? r.height + 18 : y0 - r.top;
    ghost = card!.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost-card'); ghost.style.width = `${r.width}px`;
    document.body.append(ghost); document.body.classList.add('dragging');
    on.held(card!.dataset.card!); navigator.vibrate?.(12);
    at(x0, y0);
  };
  const at = (x: number, y: number) => {
    ghost!.style.transform = `translate(${x - dx}px, ${y - dy}px) rotate(1.5deg)`;
    const to = (document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-lane]')?.dataset.lane ?? '') as Lane | '';
    if (to !== lane) { lane = to; on.over(to); }
  };
  const end = (drop: boolean) => {
    clearTimeout(hold);
    const id = card?.dataset.card, to = lane, was = !!ghost;
    ghost?.remove(); document.body.classList.remove('dragging');
    card = ghost = null; pointer = -1; lane = '';
    if (!was) return;
    on.held(''); on.over('');
    // Letting go also counts as a click on the card; that one shouldn't open it.
    const eat = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 60);
    if (drop && id && to) on.drop(id, to);
  };
  const down = (e: PointerEvent) => {
    const c = (e.target as Element).closest<HTMLElement>('[data-card]');
    if (!c || card || e.button || (e.target as Element).closest('.next, .tick')) return;
    card = c; pointer = e.pointerId; x0 = e.clientX; y0 = e.clientY; finger = e.pointerType !== 'mouse';
    if (finger) hold = setTimeout(lift, 280);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer || !card) return;
    if (ghost) { at(e.clientX, e.clientY); return; }
    if (Math.hypot(e.clientX - x0, e.clientY - y0) < 6) return;
    if (e.pointerType === 'mouse') { lift(); at(e.clientX, e.clientY); } else end(false);
  };
  const up = (e: PointerEvent) => { if (e.pointerId === pointer) end(e.type === 'pointerup'); };
  const touch = (e: TouchEvent) => { if (ghost) e.preventDefault(); };
  const menu = (e: Event) => { if (card && (e as PointerEvent).pointerType !== 'mouse') e.preventDefault(); };
  const esc = (e: KeyboardEvent) => { if (ghost && e.key === 'Escape') { e.stopPropagation(); end(false); } };
  root.addEventListener('pointerdown', down); root.addEventListener('touchmove', touch, { passive: false }); root.addEventListener('contextmenu', menu);
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('keydown', esc, true);
  return () => {
    end(false);
    root.removeEventListener('pointerdown', down); root.removeEventListener('touchmove', touch); root.removeEventListener('contextmenu', menu);
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('keydown', esc, true);
  };
}
