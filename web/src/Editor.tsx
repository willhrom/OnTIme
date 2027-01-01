import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { COLORS, EMPTY_TASK } from '../../shared/types.ts';
import type { Repeat, Task, TaskPatch } from '../../shared/types.ts';
import { addDays, weekStartOf } from '../../shared/time.ts';
import type { Draft } from './App.tsx';
import { addTask, editTask, removeTask, useStore } from './store.ts';
import { REPEATS, remindWords, spent } from './plan.ts';
import { Icon } from './Icon.tsx';

const inMinutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const clockAdd = (t: string, m: number) => { const n = (inMinutes(t) + m) % 1440; return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
/** An end before the start means it runs past midnight. */
const minutesBetween = (a: string, b: string) => (inMinutes(b) - inMinutes(a) + 1440) % 1440 || 0;

/** Opens a dialog with its element, and closes it before it goes. Browsers hold on to dialogs that are removed while open. */
export function useModal(ref: preact.RefObject<HTMLDialogElement | null>) {
  useLayoutEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
}

/** A modal that closes on Escape, on the backdrop, and gives focus back. */
export function Panel({ close, label, children }: { close: () => void; label: string; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useModal(ref);
  return <dialog ref={ref} class="panel" aria-label={label} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); close(); } }} onMouseDown={(e) => { if (e.target === ref.current) close(); }}>{children}</dialog>;
}

export function Editor({ draft, close, focus }: { draft: Draft; close: () => void; focus: (id: string) => void }) {
  const s = useStore();
  const original = useRef({ ...EMPTY_TASK, ...draft }).current;
  const [t, set] = useState(original);
  const up = (p: TaskPatch) => set((x) => ({ ...x, ...p }));
  const isNew = !draft.id;
  const [step, setStep] = useState('');
  const addStep = () => { if (step.trim() && t.steps.length < 50) { up({ steps: [...t.steps, { text: step.trim(), done: false }] }); setStep(''); } };
  const timed = t.due ? !!t.dueTime : !!t.time;
  const nextWeek = addDays(weekStartOf(s.today, s.settings.weekStart), 7);

  const save = (e?: Event) => {
    e?.preventDefault();
    const title = t.title.trim();
    if (!title) return;
    const { id: _i, ...now } = { ...t, title, steps: [...t.steps, ...(step.trim() ? [{ text: step.trim(), done: false }] : [])].filter((x) => x.text.trim()).slice(0, 50), time: t.day ? t.time : '', dueTime: t.due ? t.dueTime : '', repeat: t.day || t.due ? t.repeat : ('' as Repeat), remind: t.day || t.due ? t.remind : [] } as Task;
    if (isNew) addTask(now);
    else {
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(now)) if (JSON.stringify(v) !== JSON.stringify((original as Record<string, unknown>)[k])) patch[k] = v;
      editTask(draft.id!, patch as TaskPatch);
    }
    close();
  };
  // Giving a task its first date brings the usual reminders with it.
  const date = (p: TaskPatch) => up({ ...p, ...(!t.day && !t.due && !t.remind.length ? { remind: s.settings.defaultRemind } : {}) });
  const choices = [...new Set([0, ...(timed ? [10, 60] : []), 1440, 2880, 10080, ...t.remind])].sort((a, b) => a - b);

  return (
    <Panel close={close} label={isNew ? 'New task' : 'Edit task'}>
      <form onSubmit={save} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(e); }}>
        <textarea class="title-in" rows={1} autofocus value={t.title} maxLength={500} placeholder="What needs doing?" aria-label="Task"
          onInput={(e) => up({ title: e.currentTarget.value.replace(/\n/g, ' ') })} onKeyDown={(e) => { if (e.key === 'Enter') save(e); }} />
        <fieldset class="steps"><legend>Checklist</legend>
          {t.steps.map((x, i) => <div class={x.done ? 'done l0' : 'l0'} key={i}>
            <button type="button" class="tick" role="checkbox" aria-checked={x.done} aria-label={`Done: ${x.text}`} onClick={() => up({ steps: t.steps.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) })}><Icon n="tick" /></button>
            <input value={x.text} maxLength={300} aria-label={`Step ${i + 1}`} onInput={(e) => up({ steps: t.steps.map((y, j) => (j === i ? { ...y, text: e.currentTarget.value } : y)) })} />
            <button type="button" class="icon" aria-label={`Remove ${x.text}`} onClick={() => up({ steps: t.steps.filter((_, j) => j !== i) })}><Icon n="x" /></button></div>)}
          <div><Icon n="plus" /><input value={step} maxLength={300} placeholder="Add a step" aria-label="Add a step" enterkeyhint="done" onInput={(e) => setStep(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); addStep(); } }} /></div>
        </fieldset>
        <fieldset><legend>Plan for</legend>
          <div class="pair"><input type="date" aria-label="Planned day" value={t.day} onInput={(e) => date({ day: e.currentTarget.value })} />
            <input type="time" aria-label="Start time" value={t.time} disabled={!t.day} onInput={(e) => up({ time: e.currentTarget.value })} /></div>
          <div class="picks">{([['Today', s.today], ['Tomorrow', addDays(s.today, 1)], ['Next week', nextWeek], ['No day', '']] as const).map(([n, d]) =>
            <button type="button" key={n} aria-pressed={t.day === d} onClick={() => (d ? date({ day: d }) : up({ day: '', time: '' }))}>{n}</button>)}</div>
        </fieldset>
        <div class="pair even"><label class="stack">Duration<select value={t.mins} onChange={(e) => up({ mins: +e.currentTarget.value })}>{[...new Set([0, 5, 10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480, t.mins])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m ? spent(m) : 'Not set'}</option>)}</select></label>
          <label class="stack">Ends<input type="time" value={t.time && t.mins ? clockAdd(t.time, t.mins) : ''} disabled={!t.day || !t.time} onChange={(e) => { const end = e.currentTarget.value; if (end) up({ mins: minutesBetween(t.time, end) }); }} /></label></div>
        <label class="row">Status<select value={t.done ? 2 : t.doing ? 1 : 0} disabled={t.done} onChange={(e) => up({ doing: e.currentTarget.value === '1' })}><option value={0}>To do</option><option value={1}>Doing</option>{t.done && <option value={2}>Done</option>}</select></label>
        <fieldset><legend>Due</legend>
          <div class="pair"><input type="date" aria-label="Due date" value={t.due} onInput={(e) => date({ due: e.currentTarget.value })} />
            <input type="time" aria-label="Due time" value={t.dueTime} disabled={!t.due} onInput={(e) => up({ dueTime: e.currentTarget.value })} /></div>
          {t.due && <div class="picks"><button type="button" onClick={() => up({ due: '', dueTime: '' })}>No due date</button></div>}
        </fieldset>
        {(t.day || t.due) ? <>
          <fieldset><legend>Remind me{t.due && t.day && t.due !== t.day ? ', counting from the due date' : ''}</legend>
            <div class="picks">{choices.map((m) => <button type="button" key={m} aria-pressed={t.remind.includes(m)} onClick={() => up({ remind: t.remind.includes(m) ? t.remind.filter((x) => x !== m) : [...t.remind, m].slice(-8) })}>{remindWords(m, timed)}</button>)}</div>
          </fieldset>
          <label class="row">Repeat<select value={t.repeat} onChange={(e) => up({ repeat: e.currentTarget.value as Repeat })}>{Object.entries(REPEATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </> : <p class="hint">Pick a day or due date to add reminders or repeat this task.</p>}
        <fieldset><legend>List</legend><div class="picks">{s.settings.lists.slice(0, 5).map((l, i) => l && <button type="button" key={i} class={`pen l${i}`} aria-pressed={t.list === i} onClick={() => up({ list: i })}>{l}</button>)}</div></fieldset>
        <fieldset><legend>Color</legend><div class="swatches" role="radiogroup" aria-label="Color">
          <button type="button" role="radio" aria-checked={!t.color} class={`from-list l${t.list % 5}`} onClick={() => up({ color: 0 })}>Same as list</button>
          {COLORS.map((name, i) => <button type="button" key={name} role="radio" aria-checked={t.color === i + 1} aria-label={name} title={name} class={`l${i}`} onClick={() => up({ color: i + 1 })}><Icon n="tick" /></button>)}
        </div></fieldset>
        <label class="row">Important<input type="checkbox" class="switch" checked={t.priority > 0} onChange={(e) => up({ priority: e.currentTarget.checked ? 1 : 0 })} /></label>
        <label class="stack">Notes<textarea rows={4} maxLength={10000} value={t.notes} onInput={(e) => up({ notes: e.currentTarget.value })} /></label>
        {!isNew && !t.done && <div class="row"><span>Focus{(s.byId[draft.id!]?.focus ?? 0) > 0 && <small>{spent(s.byId[draft.id!].focus)} so far</small>}</span><span class="picks"><button type="button" disabled={!!s.settings.timer} onClick={() => { save(); focus(draft.id!); }}>Start 25 minutes</button></span></div>}
        <footer>
          {!isNew && <button type="button" class="icon danger" aria-label="Delete task" onClick={() => { const now = s.byId[draft.id!]; if (now) removeTask(now); close(); }}><Icon n="trash" /></button>}
          <span class="grow" />
          <button type="button" class="quiet" onClick={close}>Cancel</button>
          <button class="solid" disabled={!t.title.trim()}>{isNew ? 'Add task' : 'Save'}</button>
        </footer>
      </form>
    </Panel>
  );
}
