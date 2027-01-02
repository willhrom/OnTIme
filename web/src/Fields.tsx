/** The form controls OnTime uses everywhere: dropdown, date, time and duration. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { addDays, addMonths, dayDiff, weekday, weekStartOf } from '../../shared/time.ts';
import { clock, dateLong, dayNum, dayShort, monthName, relDay, spent } from './plan.ts';
import { readTime } from './quickadd.ts';
import { Icon } from './Icon.tsx';

const inMinutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const addClock = (t: string, m: number) => { const n = (inMinutes(t) + m) % 1440; return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
/** On touch screens typing a time would bring up a keyboard, so those use the device's own picker. */
const touch = matchMedia('(pointer: coarse)').matches;
let ids = 0;
const useName = () => useState(() => `f${++ids}`)[0];

/** A menu under its control, or above it when there is more room there. Closes on a click elsewhere. */
function Menu({ close, children, kind = '', ...rest }: { close: () => void; children: preact.ComponentChildren; kind?: string ; id?: string; role?: 'listbox' | 'dialog'; 'aria-label'?: string; onMouseDown?: (e: MouseEvent) => void }) {
  const ref = useRef<HTMLDivElement>(null), done = useRef(close);
  done.current = close;
  useLayoutEffect(() => {
    const el = ref.current!, box = el.parentElement!;
    const put = () => {
      const r = box.getBoundingClientRect(), below = innerHeight - r.bottom - 12, above = r.top - 12;
      el.style.minWidth = `${Math.min(r.width, innerWidth - 16)}px`;
      const most = kind === 'dates' ? 500 : 340, h = Math.min(el.scrollHeight + 2, most), up = below < h && above > below;
      el.style.maxHeight = `${Math.max(120, Math.min(most, up ? above : below))}px`;
      el.style.top = up ? `${Math.max(8, r.top - 4 - Math.min(h, above))}px` : `${r.bottom + 4}px`;
      el.style.left = `${Math.max(8, Math.min(r.left + el.offsetWidth > innerWidth - 8 ? r.right - el.offsetWidth : r.left, innerWidth - el.offsetWidth - 8))}px`;
    };
    put();
    el.querySelector('[data-at]')?.scrollIntoView({ block: kind === 'times' ? 'center' : 'nearest' });
    const out = (e: Event) => { if (!box.contains(e.target as Node)) { if ((e.target as Element).tagName === 'DIALOG') e.stopPropagation(); done.current(); } };
    // Follows its control when the page behind it scrolls.
    const moved = (e: Event) => { if (!el.contains(e.target as Node)) put(); };
    const resized = () => done.current();
    document.addEventListener('mousedown', out, true); document.addEventListener('scroll', moved, true); addEventListener('resize', resized);
    return () => { document.removeEventListener('mousedown', out, true); document.removeEventListener('scroll', moved, true); removeEventListener('resize', resized); };
  }, []);
  // Keeps focus on the control while choosing with the mouse, so Escape still closes only the menu.
  const hold = (e: MouseEvent) => { if (!(e.target as Element).closest('input, button')) e.preventDefault(); };
  return <div ref={ref} class={`menu ${kind}`} onMouseDown={hold} {...rest}>{children}</div>;
}

export interface Option<T> { value: T; label: string; note?: string; /** Closes the menu even when several can be ticked. */ closes?: boolean; dot?: string; group?: string }

/** A dropdown. Long lists get a search box. With `many`, each choice is a tick and the menu stays open. */
export function Pick<T extends string | number>({ label, value, options, set, many, show, disabled, plain }: {
  label: string; value: T | readonly T[]; options: readonly Option<T>[]; set: (v: T) => void; many?: boolean; show?: string; disabled?: boolean; plain?: boolean;
}) {
  const id = useName(), trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  const has = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  const [open, setOpen] = useState(false), [find, setFind] = useState(''), [at, setAt] = useState(0), typed = useRef({ text: '', when: 0 });
  const long = options.length > 20, words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? options.filter((o) => words.every((w) => o.label.toLowerCase().includes(w))) : options;
  const now = options.find((o) => has(o.value));
  const show_ = () => { setFind(''); setAt(Math.max(0, options.findIndex((o) => has(o.value)))); setOpen(true); };
  const close = (back = true) => { setOpen(false); if (back) trigger.current?.focus(); };
  const choose = (o?: Option<T>) => { if (!o) return; set(o.value); if (!many || o.closes) close(); };
  useEffect(() => { if (open) list.current?.querySelector(`#${id}-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at, open]);
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (!open) { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { stop(); show_(); } return; }
    const last = shown.length - 1;
    if (e.key === 'Escape') { stop(); close(); }
    else if (e.key === 'Tab') close(false);
    else if (e.key === 'ArrowDown') { stop(); setAt(Math.min(last, at + 1)); }
    else if (e.key === 'ArrowUp') { stop(); setAt(Math.max(0, at - 1)); }
    else if (!long && e.key === 'Home') { stop(); setAt(0); }
    else if (!long && e.key === 'End') { stop(); setAt(last); }
    else if (e.key === 'Enter' || (e.key === ' ' && !long)) { stop(); choose(shown[at]); }
    else if (!long && e.key.length === 1) {
      stop();
      const t = typed.current; t.text = Date.now() - t.when < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase(); t.when = Date.now();
      const i = shown.findIndex((o) => o.label.toLowerCase().startsWith(t.text)); if (i >= 0) setAt(i);
    } else e.stopPropagation();
  };
  return (
    <div class={`pick ${plain ? 'plain' : ''}`} onKeyDown={key}>
      <button ref={trigger} type="button" class="field" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open && !long ? `${id}-${at}` : undefined} disabled={disabled} onClick={() => (open ? close() : show_())}>
        {now?.dot && !many && <i class={`dot ${now.dot}`} />}<span>{show ?? now?.label ?? ''}</span><Icon n="down" /></button>
      {open && <Menu close={() => close(false)}>
        {long && <input class="menu-find" autofocus ref={(el) => { if (el && document.activeElement !== el && !find) el.focus({ preventScroll: true }); }} placeholder="Search" aria-label={`Search ${label.toLowerCase()}`} value={find} aria-controls={id} aria-activedescendant={`${id}-${at}`} onInput={(e) => { setFind(e.currentTarget.value); setAt(0); }} />}
        <div ref={list} id={id} role="listbox" aria-label={label} aria-multiselectable={many || undefined}>
          {shown.map((o, i) => <>
            {o.group && o.group !== shown[i - 1]?.group && <div class="menu-group" role="presentation">{o.group}</div>}
            <div key={o.value} id={`${id}-${i}`} role="option" aria-selected={has(o.value)} class={i === at ? 'at' : ''} data-at={i === at ? '' : undefined} onMouseMove={() => i !== at && setAt(i)} onClick={() => choose(o)}>
              {o.dot && <i class={`dot ${o.dot}`} />}<span>{o.label}</span>{o.note && <small>{o.note}</small>}<Icon n="tick" /></div></>)}
          {!shown.length && <p class="hint">Nothing matches.</p>}
        </div>
      </Menu>}
    </div>);
}

/** A text field with a list. You can pick, or type any value `read` understands. */
function Combo({ label, value, text, options, near, read, set, empty, disabled, kind }: {
  label: string; value: string; text: string; options: Option<string>[]; near: number; read: (s: string) => string | null; set: (v: string) => void; empty?: string; disabled?: boolean; kind?: string;
}) {
  const id = useName(), input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false), [typing, setTyping] = useState<string | null>(null), [at, setAt] = useState(-1);
  const finish = () => { setOpen(false); setTyping(null); setAt(-1); };
  const choose = (v: string) => { set(v); finish(); };
  const from = Math.max(0, options.findIndex((o) => o.value === value) >= 0 ? options.findIndex((o) => o.value === value) : near);
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); setOpen(true); setAt(Math.max(0, Math.min(options.length - 1, at < 0 ? (open && value ? from + (e.key === 'ArrowDown' ? 1 : -1) : from) : at + (e.key === 'ArrowDown' ? 1 : -1)))); }
    else if (e.key === 'Enter') { stop(); if (open && at >= 0) choose(options[at].value); else finish(); }
    else if (e.key === 'Escape' && open) { stop(); finish(); }
  };
  useEffect(() => { if (at >= 0) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return (
    <div class="pick combo">
      <input ref={input} class="field" role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined} autocomplete="off" disabled={disabled} placeholder={empty} value={typing ?? text}
        onFocus={(e) => e.currentTarget.select()} onClick={() => setOpen(true)} onBlur={finish} onKeyDown={key}
        onInput={(e) => { const v = e.currentTarget.value; setTyping(v); setOpen(true); setAt(-1); const r = read(v.trim()); if (r !== null) set(r); }} />
      {open && <Menu close={finish} kind={kind} id={id} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}>
        {options.map((o, i) => <div key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} class={i === at ? 'at' : ''} data-at={i === from ? '' : undefined} onClick={() => choose(o.value)}><span>{o.label}</span>{o.note && <small>{o.note}</small>}<Icon n="tick" /></div>)}
      </Menu>}
    </div>);
}

const TIMES = Array.from({ length: 96 }, (_, i) => addClock('00:00', i * 15)).map((value) => ({ value, label: clock(value) }));
/** "3", "3:30pm", "1530" or "noon". */
function typedTime(s: string) {
  s = s.toLowerCase().replace(/\./g, ':').replace(/\s+/g, '').replace(/([ap])$/, '$1m').replace(/^(\d{1,2})(\d\d)(?=$|[ap])/, '$1:$2');
  if (!/^(noon|(\d|1\d|2[0-3])(:[0-5]\d)?([ap]m)?|0\d(:[0-5]\d)?)$/.test(s)) return null;
  return readTime(s) || null;
}
/** `now` is where the list opens when nothing is set. Without `empty` the time can't be cleared. */
/** The phone's own time picker, behind a time written the way the rest of the app writes it. */
const TimeFace = ({ label, value, empty, disabled, set }: { label: string; value: string; empty?: string; disabled?: boolean; set: (v: string) => void }) => (
  <label class={`field time-face ${value ? '' : 'unset'}`}><span aria-hidden="true">{value ? clock(value) : empty}</span>
    <input type="time" aria-label={label} required={!empty} disabled={disabled} value={value} onInput={(e) => set(e.currentTarget.value)} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* opens by itself */ } }} /></label>);

export function TimePick({ label, value, set, empty, now = '09:00', disabled }: { label: string; value: string; set: (v: string) => void; empty?: string; now?: string; disabled?: boolean }) {
  if (touch) return <TimeFace label={label} value={value} empty={empty} disabled={disabled} set={(v) => (v || empty) && set(v)} />;
  return <Combo label={label} value={value} text={value && clock(value)} kind="times" empty={empty} disabled={disabled} near={Math.ceil(inMinutes(value || now) / 15) % 96} set={set}
    options={empty && value ? [{ value: '', label: 'No time' }, ...TIMES] : TIMES} read={(s) => (s ? typedTime(s) : empty ? '' : null)} />;
}

const until = (start: string, end: string) => (inMinutes(end) - inMinutes(start) + 1440) % 1440;
/** Reads an end time as minutes after the start. "4" or "1:30" means the next one after the start; "1h 15m" or "45 min" work too. */
function typedEnd(s: string, start: string) {
  s = s.toLowerCase().replace(/^(until|to)\s*/, '').trim();
  const long = /^(?:(\d{1,2}(?:\.\d+)?)\s*(?:h|hr|hrs|hours?))?\s*(?:(\d{1,4})\s*(?:m|min|mins|minutes))?$/.exec(s);
  if (long && s) { const n = Math.round(+(long[1] || 0) * 60) + +(long[2] || 0); return n > 0 && n <= 1440 ? n : null; }
  const end = typedTime(s);
  if (!end) return null;
  const n = until(start, end);
  return (/[ap]|noon/.test(s) || inMinutes(end) >= 780 ? n : n % 720) || null;
}
/** When something ends, kept as its length so moving the start moves the end along. */
export function EndPick({ start, mins, set, disabled }: { start: string; mins: number; set: (mins: number) => void; disabled?: boolean }) {
  const end = start && mins ? addClock(start, mins) : '';
  if (touch) return <TimeFace label="End time" value={end} empty="End" disabled={disabled} set={(v) => set(v ? until(start, v) : 0)} />;
  const steps = disabled ? [] : [...new Set([...Array.from({ length: 49 }, (_, i) => (i + 1) * 15 - (inMinutes(start) % 15)), ...(mins ? [mins] : [])])].sort((a, b) => a - b);
  return <Combo label="End time" kind="times" value={String(mins)} text={end && clock(end)} empty="End" disabled={disabled} near={3} set={(v) => set(+v)}
    options={[...(mins ? [{ value: '0', label: 'No end time' }] : []), ...steps.map((m) => ({ value: String(m), label: clock(addClock(start, m)), note: spent(m) }))]}
    read={(s) => { const n = s ? typedEnd(s, start) : 0; return n === null ? null : String(n); }} />;
}

/** A date with the usual shortcuts and a small calendar. */
export function DatePick({ label, value, set, today, weekStart, empty, plain }: { label: string; value: string; set: (d: string) => void; today: string; weekStart: number; empty: string; plain?: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null), grid = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false), [at, setAt] = useState(value || today), [keys, setKeys] = useState(0);
  const first = at.slice(0, 8) + '01', from = weekStartOf(first, weekStart), days = Array.from({ length: 42 }, (_, i) => addDays(from, i)).filter((d, i) => i < 35 || addDays(d, -(i % 7)).slice(0, 7) === at.slice(0, 7));
  const close = (back = true) => { setOpen(false); if (back) trigger.current?.focus(); };
  const choose = (d: string) => { set(d); close(); };
  useLayoutEffect(() => { if (open) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true }); }, [open, keys]);
  const words = (d: string) => { const r = relDay(d, today); return ['today', 'tomorrow', 'yesterday'].includes(r) ? r[0].toUpperCase() + r.slice(1) : `${dayShort(d)}, ${monthName(d).slice(0, 3)} ${dayNum(d)}${Math.abs(dayDiff(d, today)) < 180 ? '' : `, ${d.slice(0, 4)}`}`; };
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setAt(value || today); setOpen(true); } return; }
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (!grid.current?.contains(e.target as Node)) return;
    const to = { ArrowLeft: addDays(at, -1), ArrowRight: addDays(at, 1), ArrowUp: addDays(at, -7), ArrowDown: addDays(at, 7), PageUp: addMonths(at, -1), PageDown: addMonths(at, 1) }[e.key];
    if (to) { e.preventDefault(); setAt(to); setKeys(keys + 1); }
  };
  return (
    <div class={`pick ${plain ? 'plain' : ''}`} onKeyDown={key}>
      <button ref={trigger} type="button" class={`field ${value ? '' : 'unset'}`} aria-label={`${label}: ${value ? dateLong(value) : empty}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setAt(value || today); setOpen(!open); }}><span>{value ? words(value) : empty}</span><Icon n="down" /></button>
      {open && <Menu close={() => close(false)} kind="dates" role="dialog" aria-label={label}>
        <div class="date-quick">{([['Today', today], ['Tomorrow', addDays(today, 1)], ['Next week', addDays(weekStartOf(today, weekStart), 7)]] as const).map(([n, d]) => <button type="button" key={n} aria-pressed={value === d} onClick={() => choose(d)}>{n}</button>)}</div>
        <div class="mini-head"><strong aria-live="polite">{monthName(at)}</strong>
          <button type="button" class="icon" aria-label="Earlier month" onClick={() => setAt(addMonths(at, -1))}><Icon n="left" /></button><button type="button" class="icon" aria-label="Later month" onClick={() => setAt(addMonths(at, 1))}><Icon n="right" /></button></div>
        <div class="mini-grid" ref={grid}>{days.slice(0, 7).map((d) => <span key={weekday(d)}>{dayShort(d).slice(0, 2)}</span>)}
          {days.map((d) => <button type="button" key={d} tabIndex={d === at ? 0 : -1} aria-label={dateLong(d)} aria-pressed={d === value} class={`${d.slice(0, 7) === at.slice(0, 7) ? '' : 'out'} ${d === today ? 'is-today' : ''} ${d === value ? 'today' : ''}`} onClick={() => choose(d)}>{dayNum(d)}</button>)}</div>
        {value && <button type="button" class="menu-clear" onClick={() => choose('')}>{empty === 'None' ? 'Remove date' : empty}</button>}
      </Menu>}
    </div>);
}
