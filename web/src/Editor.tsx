import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { COLORS, EMPTY_TASK, webLink } from '../../shared/types.ts';
import type { Repeat, Task, TaskPatch } from '../../shared/types.ts';
import { anchor, localDate, localTime, zoned } from '../../shared/time.ts';
import type { Draft } from './App.tsx';
import { addTask, editTask, removeTask, say, useStore } from './store.ts';
import type { View } from './store.ts';
import { REMIND, REMIND_MOST, REPEATS, asDoing, clock, isDoing, relDay, remindWords, spent } from './plan.ts';
import { DatePick, EndPick, Pick, TimePick } from './Fields.tsx';
import { ProjectPick } from './Projects.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';

/** Details that only take up room once you want them. */
const EXTRAS = [
  { key: 'place', name: 'Location', max: 300, act: 'Map', url: (v: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.trim())}` },
  { key: 'link', name: 'Link', max: 2000, act: 'Open', url: webLink },
  { key: 'people', name: 'People', max: 300, act: '', url: () => '' },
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

export function Editor({ draft, close }: { draft: Draft; close: () => void }) {
  const s = useStore();
  const original = useRef({ ...EMPTY_TASK, ...draft }).current;
  const [t, set] = useState(original);
  const up = (p: TaskPatch) => set((x) => ({ ...x, ...p }));
  const isNew = !draft.id;
  const [step, setStep] = useState(''), [added, setAdded] = useState<string[]>([]);
  const addStep = () => { if (step.trim() && t.steps.length < 50) { up({ steps: [...t.steps, { text: step.trim(), done: false }] }); setStep(''); } };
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
  const dated = !!(t.day || t.due);

  // Details only take up a line once they are set; the rest wait as buttons below.
  const details: { key: string; name: string; icon: IconName; on: boolean; when?: boolean }[] = [
    { key: 'remind', name: 'Reminder', icon: 'bell', on: t.remind.length > 0, when: dated }, { key: 'repeat', name: 'Repeat', icon: 'repeat', on: !!t.repeat, when: dated },
    { key: 'due', name: 'Due date', icon: 'flag', on: !!t.due }, { key: 'mins', name: 'Duration', icon: 'clock', on: t.mins > 0, when: !t.time },
    ...EXTRAS.map((x) => ({ key: x.key, name: x.name, icon: x.key, on: !!original[x.key] })),
    { key: 'project', name: 'Project', icon: 'folder', on: !!t.project, when: s.projects.length > 0 }, { key: 'steps', name: 'Checklist', icon: 'list', on: original.steps.length > 0 },
  ];
  const has = (key: string) => details.some((d) => d.key === key && d.when !== false && (d.on || added.includes(key)));
  /** A line added by its button opens, or is ready to type in, straight away. */
  const fresh = (key: string) => (el: HTMLElement | null) => {
    if (!el || el.dataset.met) return;
    el.dataset.met = '1';
    if (added.includes(key)) { const first = el.querySelector<HTMLElement>('input, button'); first?.focus(); if (first?.tagName === 'BUTTON') first.click(); }
  };

  return (
    <Panel close={close} label={isNew ? 'New task' : 'Edit task'}>
      <form onSubmit={save} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(e); }}>
        <div class="title-row">
          <textarea class="title-in" rows={1} autofocus={isNew} value={t.title} maxLength={500} placeholder="Title" aria-label="Title" enterkeyhint="done"
            onInput={(e) => up({ title: e.currentTarget.value.replace(/\n/g, ' ') })} onKeyDown={(e) => { if (e.key === 'Enter') save(e); }} />
          <button type="button" class="icon star" aria-pressed={t.priority > 0} aria-label="Important" title="Important" onClick={() => up({ priority: t.priority ? 0 : 1 })}><Icon n="star" /></button>
        </div>
        <div class="facts">
          <div class={`fact ${t.day ? '' : 'blank'}`}><Icon n="day" /><DatePick plain label="Day" value={t.day} empty="Date" {...dates} set={(day) => (day ? date({ day }) : up({ day: '', time: '' }))} /></div>
          <div class={`fact times ${t.time ? '' : 'blank'}`}><Icon n="clock" />
            <TimePick label="Start time" value={t.time} empty="Time" now={soon} set={(time) => (time && !t.day ? date({ time, day: s.today }) : up({ time }))} />
            {t.time && <><i>–</i><EndPick start={t.time} mins={t.mins} set={(mins) => up({ mins })} /></>}
            {t.time && t.mins > 0 && <small>{spent(t.mins)}{minutesLeft(t.time) < t.mins ? ', next day' : ''}</small>}</div>
          {has('mins') && <div class={`fact ${t.mins ? '' : 'blank'}`} ref={fresh('mins')}><Icon n="clock" /><Pick plain label="Duration" value={t.mins} show={t.mins ? undefined : 'Duration'} options={[...new Set([0, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240, t.mins])].sort((a, b) => a - b).map((m) => ({ value: m, label: m ? spent(m) : 'None' }))} set={(mins) => up({ mins })} /></div>}
          {has('remind') && <Reminders t={t} set={(remind) => up({ remind })} s={s} fresh={fresh('remind')} />}
          {has('repeat') && <div class={`fact ${t.repeat ? '' : 'blank'}`} ref={fresh('repeat')}><Icon n="repeat" /><Pick plain label="Repeat" value={t.repeat} show={t.repeat ? undefined : 'Repeat'} options={Object.entries(REPEATS).map(([value, label]) => ({ value: value as Repeat, label }))} set={(repeat) => up({ repeat })} /></div>}
          {has('due') && <div class={`fact times ${t.due ? '' : 'blank'}`} ref={fresh('due')}><Icon n="flag" />{t.due && <i>Due</i>}<DatePick plain label="Due date" value={t.due} empty="Due date" {...dates} set={(due) => (due ? date({ due }) : up({ due: '', dueTime: '' }))} />
            {t.due && <TimePick label="Due time" value={t.dueTime} empty="Time" now="17:00" set={(dueTime) => up({ dueTime })} />}</div>}
          {EXTRAS.filter((x) => has(x.key)).map((x) => { const go = t[x.key].trim() && x.url(t[x.key]); return (
            <div class="fact" key={x.key} ref={fresh(x.key)}><Icon n={x.key} />
              <input aria-label={x.name} placeholder={x.name} maxLength={x.max} value={t[x.key]} autocomplete="off" inputMode={x.key === 'link' ? 'url' : 'text'} enterkeyhint="done"
                onInput={(e) => up({ [x.key]: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.currentTarget.blur(); } }} />
              {go && <a class="link" href={go} target="_blank" rel="noopener noreferrer">{x.act}</a>}</div>); })}
        </div>
        <div class="facts">
          <div class="fact"><Icon n="tasks" /><Pick plain label="List" value={t.list} options={s.settings.lists.slice(0, 5).map((label, value) => ({ value, label, dot: `l${value}` })).filter((o) => o.label || o.value === t.list)} set={(list) => up({ list })} />
            <Pick plain label="Color" value={t.color} show={t.color ? undefined : 'Color'} options={[{ value: 0, label: 'Same as list' }, ...COLORS.map((label, i) => ({ value: i + 1, label, dot: `l${i}` }))]} set={(color) => up({ color })} /></div>
          {has('project') && <div class={`fact ${t.project ? '' : 'blank'}`} ref={fresh('project')}><Icon n="folder" /><ProjectPick s={s} value={t.project} set={(project) => up({ project })} /></div>}
          {!isNew && !t.done && <div class="fact"><Icon n="board" /><div class="seg" role="radiogroup" aria-label="Status">{['To do', 'Doing'].map((n, v) => <button type="button" key={n} role="radio" aria-checked={isDoing(t, s.today, soon) === (v === 1)} onClick={() => up(asDoing(t, v === 1))}>{n}</button>)}</div></div>}
          {has('steps') && <div class="fact tall" ref={(el) => { if (el && added.includes('steps') && !el.dataset.met) { el.dataset.met = '1'; el.querySelector<HTMLElement>('input')?.focus(); } }}><Icon n="list" /><div class="steps" role="group" aria-label="Checklist">
            {t.steps.map((x, i) => <div class={x.done ? 'done l0' : 'l0'} key={i}>
              <button type="button" class="tick" role="checkbox" aria-checked={x.done} aria-label={`Done: ${x.text}`} onClick={() => up({ steps: t.steps.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) })}><Icon n="tick" /></button>
              <input value={x.text} maxLength={300} aria-label={`Step ${i + 1}`} onInput={(e) => up({ steps: t.steps.map((y, j) => (j === i ? { ...y, text: e.currentTarget.value } : y)) })} />
              <button type="button" class="icon" aria-label={`Remove ${x.text}`} onClick={() => up({ steps: t.steps.filter((_, j) => j !== i) })}><Icon n="x" /></button></div>)}
            <div><input value={step} maxLength={300} placeholder="Add step" aria-label="Add a step" enterkeyhint="done" onInput={(e) => setStep(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); addStep(); } }} /></div>
          </div></div>}
          <div class="fact tall"><Icon n="note" /><textarea rows={1} maxLength={10000} placeholder="Notes" aria-label="Notes" value={t.notes} onInput={(e) => up({ notes: e.currentTarget.value })} /></div>
        </div>
        <div class="add-extra">{details.filter((d) => d.when !== false && !has(d.key)).map((d) => <button type="button" key={d.key} onClick={() => setAdded([...added, d.key])}><Icon n={d.icon} />{d.name}</button>)}</div>
        <footer>
          {!isNew && <button type="button" class="icon danger" aria-label="Delete task" onClick={() => { const now = s.byId[draft.id!]; if (now) removeTask(now); close(); }}><Icon n="trash" /></button>}
          <span class="grow" />
          <button type="button" class="quiet" onClick={close}>Cancel</button>
          <button class="solid" disabled={!t.title.trim()}>{isNew ? 'Add' : 'Save'}</button>
        </footer>
      </form>
    </Panel>
  );
}

const UNITS = [{ value: 1, label: 'minutes before' }, { value: 60, label: 'hours before' }, { value: 1440, label: 'days before' }, { value: 10080, label: 'weeks before' }, { value: 0, label: 'exact time' }];

/** When to be reminded: the usual choices, any amount of time before, or a moment picked by hand. */
function Reminders({ t, set, s, fresh }: { fresh: (el: HTMLElement | null) => void; t: Omit<Task, 'id'>; set: (remind: number[]) => void; s: View }) {
  const [own, setOwn] = useState(false), [n, setN] = useState('20'), [unit, setUnit] = useState(1), [day, setDay] = useState(''), [time, setTime] = useState('18:00');
  const from = anchor(t, s.settings);
  if (!from) return null;
  const timed = from.kind === 'day' ? !!t.time : !!t.dueTime, words = (m: number) => (m === 0 && from.kind === 'due' ? (timed ? 'When it’s due' : 'That morning') : remindWords(m, timed));
  const on = [...t.remind].sort((a, b) => a - b), most = on.length >= 8;
  /** When a reminder would come, so nobody has to count back. */
  const when = (m: number) => { const at = from.at - m * 60000; if (at < Date.now()) return 'passed'; return `${relDay(localDate(at, s.settings.tz), s.today)} ${clock(localTime(at, s.settings.tz))}`; };
  /** Too late to be any use, unless the item comes round again. */
  const gone = (m: number) => !t.repeat && from.at - m * 60000 < Date.now();
  const minutes = unit ? (/^\d{1,5}$/.test(n.trim()) ? +n * unit : NaN) : Math.round((from.at - zoned(day || localDate(from.at, s.settings.tz), time, s.settings.tz)) / 60000);
  const wrong = most ? '8 reminders at most.' : Number.isNaN(minutes) ? 'Enter a number.' : minutes < 0 ? `After it ${from.kind === 'due' ? 'is due' : 'starts'}.` : minutes > REMIND_MOST ? '60 days at most.' : on.includes(minutes) ? 'Already added.' : gone(minutes) ? 'Already passed.' : '';
  const add = () => { if (!wrong) { set([...t.remind, minutes]); setOwn(false); } };
  const list = [...new Set([...(timed ? REMIND.timed : REMIND.allDay).filter((m) => from.at < Date.now() || !gone(m)), ...on])].sort((a, b) => a - b);
  return <>
    <div class={`fact ${on.length ? '' : 'blank'}`} ref={fresh}><Icon n="bell" />
      <Pick plain many label="Remind me" value={on} show={on.map(words).join(', ') || 'Reminder'}
        options={[{ value: -1, label: 'Custom…', closes: true }, ...list.map((m) => ({ value: m, label: words(m), note: when(m) }))]}
        set={(m) => { if (m < 0) { setOwn(true); const before = localDate(from.at - 864e5, s.settings.tz), soonest = before > s.today ? before : localDate(from.at, s.settings.tz); setDay(soonest); setTime(before > s.today ? '18:00' : localTime(from.at, s.settings.tz)); } else if (on.includes(m)) set(t.remind.filter((x) => x !== m)); else if (most) say('8 reminders at most.'); else set([...t.remind, m]); }} /></div>
    {own && <div class="own-reminder" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as Element).tagName === 'INPUT' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); add(); } }}>
      <div>{unit > 0 && <input class="field" inputMode="numeric" value={n} maxLength={5} aria-label="How long before" ref={(el) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.select(); } }} onInput={(e) => setN(e.currentTarget.value)} />}
        <Pick label="Counted in" value={unit} options={UNITS} set={setUnit} />
        </div>{!unit && <div class="own-exact"><DatePick label="Reminder day" value={day} empty="Day" today={s.today} weekStart={s.settings.weekStart} set={setDay} /><TimePick label="Reminder time" value={time} set={setTime} /></div>}
      <p class="hint" aria-live="polite">{wrong || (when(minutes) === 'passed' ? 'From the next repeat' : when(minutes))}</p>
      <div><button type="button" class="quiet" onClick={() => setOwn(false)}>Cancel</button><button type="button" class="solid" disabled={!!wrong} onClick={add}>Add</button></div></div>}
  </>;
}
