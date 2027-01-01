import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { COLORS, EMPTY_TASK, webLink } from '../../shared/types.ts';
import type { Repeat, Task, TaskPatch } from '../../shared/types.ts';
import { dayDiff, localTime } from '../../shared/time.ts';
import type { Draft } from './App.tsx';
import { addTask, editTask, removeTask, useStore } from './store.ts';
import { REPEATS, remindWords, spent } from './plan.ts';
import { DatePick, EndPick, Pick, TimePick } from './Fields.tsx';
import { Icon } from './Icon.tsx';

/** Details that only take up room once you want them. */
const EXTRAS = [
  { key: 'place', name: 'Location', hint: 'Address or place', max: 300, act: 'Map', url: (v: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.trim())}` },
  { key: 'link', name: 'Link', hint: 'Video call, tickets or any web page', max: 2000, act: 'Open', url: webLink },
  { key: 'people', name: 'People', hint: 'Who it’s with', max: 300, act: '', url: () => '' },
] as const;

const minutesLeft = (t: string) => 1440 - +t.slice(0, 2) * 60 - +t.slice(3);

/** Opens a dialog with its element, and closes it before it goes. Browsers hold on to dialogs that are removed while open. */
export function useModal(ref: preact.RefObject<HTMLDialogElement | null>) {
  useLayoutEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
}

/** A modal that closes on Escape, on the backdrop, and gives focus back. */
export function Panel({ close, label, kind = '', children }: { close: () => void; label: string; kind?: string; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useModal(ref);
  return <dialog ref={ref} class={`panel ${kind}`} aria-label={label} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); close(); } }} onMouseDown={(e) => { if (e.target === ref.current) close(); }}>{children}</dialog>;
}

export function Editor({ draft, close, focus }: { draft: Draft; close: () => void; focus: (id: string) => void }) {
  const s = useStore();
  const original = useRef({ ...EMPTY_TASK, ...draft }).current;
  const [t, set] = useState(original);
  const up = (p: TaskPatch) => set((x) => ({ ...x, ...p }));
  const isNew = !draft.id;
  const [step, setStep] = useState(''), [shown, setShown] = useState<string[]>(EXTRAS.map((x) => x.key).filter((k) => original[k]));
  const addStep = () => { if (step.trim() && t.steps.length < 50) { up({ steps: [...t.steps, { text: step.trim(), done: false }] }); setStep(''); } };
  const timed = t.due ? !!t.dueTime : !!t.time;
  const dates = { today: s.today, weekStart: s.settings.weekStart }, soon = localTime(Date.now(), s.settings.tz);

  const save = (e?: Event) => {
    e?.preventDefault();
    const title = t.title.trim();
    if (!title) return;
    const { id: _i, ...now } = { ...t, title, place: t.place.trim(), people: t.people.trim(), link: t.link.trim(), steps: [...t.steps, ...(step.trim() ? [{ text: step.trim(), done: false }] : [])].filter((x) => x.text.trim()).slice(0, 50), time: t.day ? t.time : '', dueTime: t.due ? t.dueTime : '', repeat: t.day || t.due ? t.repeat : ('' as Repeat), remind: t.day || t.due ? t.remind : [] } as Task;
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
  const choices = [...new Set([0, ...(timed ? [10, 30, 60] : []), 1440, 2880, 10080, ...t.remind])].sort((a, b) => a - b);
  const reminders = [...t.remind].sort((a, b) => a - b).map((m) => remindWords(m, timed));
  const dated = !!(t.day || t.due);

  return (
    <Panel close={close} label={isNew ? 'New task' : 'Edit task'}>
      <form onSubmit={save} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(e); }}>
        <textarea class="title-in" rows={1} autofocus value={t.title} maxLength={500} placeholder="What needs doing?" aria-label="Task"
          onInput={(e) => up({ title: e.currentTarget.value.replace(/\n/g, ' ') })} onKeyDown={(e) => { if (e.key === 'Enter') save(e); }} />
        <div class="when">
          <DatePick label="Day" value={t.day} empty="No day" {...dates} set={(day) => (day ? date({ day }) : up({ day: '', time: '' }))} />
          <TimePick label="Start time" value={t.time} empty="Start" now={soon} set={(time) => (time && !t.day ? date({ time, day: s.today }) : up({ time }))} />
          <EndPick start={t.time} mins={t.mins} disabled={!t.time} set={(mins) => up({ mins })} />
          {t.time && t.mins > 0 && <p class="hint">{spent(t.mins)}{minutesLeft(t.time) < t.mins ? ', ends the next day' : ''}</p>}
        </div>
        <div class="extras">
          {EXTRAS.filter((x) => shown.includes(x.key)).map((x) => { const go = t[x.key].trim() && x.url(t[x.key]); return (
            <div class="extra" key={x.key}><Icon n={x.key} />
              <input aria-label={x.name} placeholder={x.hint} maxLength={x.max} value={t[x.key]} autocomplete="off" inputMode={x.key === 'link' ? 'url' : 'text'} ref={(el) => { if (el && !original[x.key] && !el.dataset.met) { el.dataset.met = '1'; el.focus(); } }}
                onInput={(e) => up({ [x.key]: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) e.preventDefault(); }} />
              {go && <a class="link" href={go} target="_blank" rel="noopener noreferrer">{x.act}</a>}</div>); })}
          {shown.length < EXTRAS.length && <div class="add-extra">{EXTRAS.filter((x) => !shown.includes(x.key)).map((x) => <button type="button" key={x.key} onClick={() => setShown([...shown, x.key])}><Icon n={x.key} />{x.name}</button>)}</div>}
        </div>
        <div class="props">
          {!t.time && <div><span>Takes</span><Pick plain label="How long it takes" value={t.mins} options={[...new Set([0, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240, t.mins])].sort((a, b) => a - b).map((m) => ({ value: m, label: m ? spent(m) : 'Not set' }))} set={(mins) => up({ mins })} /></div>}
          <div><span>Due</span><div>{t.due && <TimePick label="Due time" value={t.dueTime} empty="Time" now="17:00" set={(dueTime) => up({ dueTime })} />}
            <DatePick plain label="Due date" value={t.due} empty="None" {...dates} set={(due) => (due ? date({ due }) : up({ due: '', dueTime: '' }))} /></div></div>
          {dated && <>
            <div><span>Remind me{t.due && t.day && dayDiff(t.due, t.day) !== 0 && reminders.length > 0 && <small>Counted from the due date</small>}</span>
              <Pick plain many label="Remind me" value={t.remind} show={!reminders.length ? 'Never' : reminders.length > 1 ? `${reminders[0]} + ${reminders.length - 1}` : reminders[0]} options={choices.map((m) => ({ value: m, label: remindWords(m, timed) }))}
                set={(m) => up({ remind: t.remind.includes(m) ? t.remind.filter((x) => x !== m) : [...t.remind, m].slice(-8) })} /></div>
            <div><span>Repeat</span><Pick plain label="Repeat" value={t.repeat} options={Object.entries(REPEATS).map(([value, label]) => ({ value: value as Repeat, label }))} set={(repeat) => up({ repeat })} /></div>
          </>}
        </div>
        <div class="props">
          <div><span>List</span><Pick plain label="List" value={t.list} options={s.settings.lists.slice(0, 5).map((label, value) => ({ value, label, dot: `l${value}` })).filter((o) => o.label || o.value === t.list)} set={(list) => up({ list })} /></div>
          <div><span>Color</span><Pick plain label="Color" value={t.color} options={[{ value: 0, label: 'Same as list', dot: `l${t.list % 5}` }, ...COLORS.map((label, i) => ({ value: i + 1, label, dot: `l${i}` }))]} set={(color) => up({ color })} /></div>
          <label><span>Important <Icon n="star" /></span><input type="checkbox" class="switch" checked={t.priority > 0} onChange={(e) => up({ priority: e.currentTarget.checked ? 1 : 0 })} /></label>
          {!isNew && !t.done && <div><span>Status</span><Pick plain label="Status" value={t.doing ? 1 : 0} options={[{ value: 0, label: 'To do' }, { value: 1, label: 'Doing' }]} set={(v) => up({ doing: v === 1 })} /></div>}
        </div>
        <fieldset class="steps"><legend>Checklist</legend>
          {t.steps.map((x, i) => <div class={x.done ? 'done l0' : 'l0'} key={i}>
            <button type="button" class="tick" role="checkbox" aria-checked={x.done} aria-label={`Done: ${x.text}`} onClick={() => up({ steps: t.steps.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) })}><Icon n="tick" /></button>
            <input value={x.text} maxLength={300} aria-label={`Step ${i + 1}`} onInput={(e) => up({ steps: t.steps.map((y, j) => (j === i ? { ...y, text: e.currentTarget.value } : y)) })} />
            <button type="button" class="icon" aria-label={`Remove ${x.text}`} onClick={() => up({ steps: t.steps.filter((_, j) => j !== i) })}><Icon n="x" /></button></div>)}
          <div><Icon n="plus" /><input value={step} maxLength={300} placeholder="Add a step" aria-label="Add a step" enterkeyhint="done" onInput={(e) => setStep(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); addStep(); } }} /></div>
        </fieldset>
        <label class="stack">Notes<textarea rows={2} maxLength={10000} placeholder="Add details" value={t.notes} onInput={(e) => up({ notes: e.currentTarget.value })} /></label>
        <footer>
          {!isNew && <button type="button" class="icon danger" aria-label="Delete task" onClick={() => { const now = s.byId[draft.id!]; if (now) removeTask(now); close(); }}><Icon n="trash" /></button>}
          {!isNew && !t.done && <button type="button" class="quiet" disabled={!!s.settings.timer} title={`Start a 25 minute focus session${(s.byId[draft.id!]?.focus ?? 0) > 0 ? `. ${spent(s.byId[draft.id!].focus)} so far` : ''}`} onClick={() => { save(); focus(draft.id!); }}>Focus</button>}
          <span class="grow" />
          <button type="button" class="quiet" onClick={close}>Cancel</button>
          <button class="solid" disabled={!t.title.trim()}>{isNew ? 'Add task' : 'Save'}</button>
        </footer>
      </form>
    </Panel>
  );
}
