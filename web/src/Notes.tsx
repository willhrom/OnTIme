import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { webLink } from '../../shared/types.ts';
import type { Note } from '../../shared/types.ts';
import { addNote, addTask, editNote, removeNote, say, short, state } from './store.ts';
import type { View } from './store.ts';
import { parseQuick } from './quickadd.ts';
import { dateLong, dateShort, relDay } from './plan.ts';
import { blocks, enter, format, linksTo, plain, renameLinks, spans, toggleLine } from './markdown.ts';
import type { Block } from './markdown.ts';
import { localDate } from '../../shared/time.ts';
import { ProjectPick } from './Projects.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';

const TEMPLATES: { name: string; title: (today: string) => string; body: string }[] = [
  { name: 'Meeting', title: (d) => `Meeting, ${dateShort(d)}`, body: '**With:** \n\n## Talked about\n- \n\n## Decided\n- \n\n## Next steps\n- [ ] ' },
  { name: 'Daily page', title: dateLong, body: '## Top three\n- [ ] \n- [ ] \n- [ ] \n\n## Notes\n\n\n## Went well\n- ' },
  { name: 'Weekly review', title: (d) => `Week of ${dateShort(d)}`, body: '## Finished\n- \n\n## Still open\n- [ ] \n\n## Learned\n- \n\n## Next week\n- [ ] ' },
  { name: 'Project brief', title: () => '', body: '## Goal\n\n\n## Why it matters\n\n\n## Steps\n- [ ] \n\n## Risks\n- ' },
  { name: 'Decision', title: () => '', body: '## Question\n\n\n## For\n- \n\n## Against\n- \n\n## Decision\n' },
];

export function Notes({ s, picked, pick }: { s: View; picked: string; pick: (id: string) => void }) {
  const [find, setFind] = useState('');
  const wide = innerWidth > 760, note = s.notes.find((n) => n.id === picked) ?? (wide ? s.notes[0] : undefined);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean), shown = s.notes.filter((n) => words.every((w) => `${n.title} ${n.body} ${s.projectById[n.project]?.title ?? ''}`.toLowerCase().includes(w)));
  return (
    <div class={`notes ${note ? 'has-note' : ''}`}>
      <div class="note-list">
        <div class="note-top"><input class="field" type="search" value={find} placeholder="Find a note" aria-label="Find a note" onInput={(e) => setFind(e.currentTarget.value)} /><button class="solid" onClick={() => { setFind(''); pick(addNote()); }}>New</button></div>
        {shown.map((n) => <NoteItem key={n.id} n={n} s={s} on={note?.id === n.id} open={() => pick(n.id)} />)}
        {!s.notes.length && <p class="empty">Meeting notes, ideas, lists. They sync to all your devices.</p>}
        {s.notes.length > 0 && !shown.length && <p class="empty">No notes match.</p>}
      </div>
      {note ? <Page key={note.id} note={note} s={s} pick={pick} /> : <p class="empty note-none">Pick a note, or start a new one.</p>}
    </div>
  );
}

export function NoteItem({ n, s, on, open, bare }: { n: Note; s: View; on?: boolean; open: () => void; bare?: boolean }) {
  const d = localDate(n.updated, s.settings.tz), project = !bare && s.projectById[n.project];
  return <button class="note-item" aria-current={on ? 'true' : undefined} onClick={open}>
    <strong>{n.title || 'Untitled'}{n.pinned && <Icon n="pin" />}</strong><span>{[relDay(d, s.today) === 'today' ? 'Today' : dateShort(d), project ? project.title || 'Untitled project' : '', plain(n.body.slice(0, 400)).slice(0, 70)].filter(Boolean).join('   ')}</span></button>;
}

/** Puts text in as if typed, so undo keeps working. */
function put(el: HTMLTextAreaElement, e: { from: number; to: number; insert: string }) {
  el.focus({ preventScroll: true }); el.setSelectionRange(e.from, e.to);
  if (!(e.insert ? document.execCommand('insertText', false, e.insert) : e.from === e.to || document.execCommand('delete'))) { el.setRangeText(e.insert, e.from, e.to, 'end'); el.dispatchEvent(new Event('input', { bubbles: true })); }
}

function Page({ note, s, pick }: { note: Note; s: View; pick: (id: string) => void }) {
  const [title, setTitle] = useState(note.title), [body, setBody] = useState(note.body), [editing, setEditing] = useState(false), [asking, setAsking] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null), saved = useRef({ title: note.title, body: note.body }), now = useRef({ title, body }), caret = useRef(0), called = useRef(note.title);
  // Kept in step as you type, not on redraw, so an update arriving mid-keystroke can't replace your words.
  const type = (p: Partial<{ title: string; body: string }>) => { now.current = { ...now.current, ...p }; setTitle(now.current.title); setBody(now.current.body); };
  const save = () => {
    const { title: t, body: b } = now.current, was = saved.current;
    if (t === was.title && b === was.body) return;
    editNote(note.id, { ...(t !== was.title ? { title: t } : {}), ...(b !== was.body ? { body: b } : {}) });
    saved.current = { title: t, body: b };
  };
  // Save shortly after typing stops, and straight away when leaving.
  useEffect(() => { const t = setTimeout(save, 700); return () => clearTimeout(t); }, [title, body]);
  useEffect(() => { const flush = () => save(); addEventListener('pagehide', flush); document.addEventListener('visibilitychange', flush); return () => { flush(); removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', flush); }; }, []);
  // Take changes from another device unless there is unsaved typing here.
  useEffect(() => {
    if (now.current.title !== saved.current.title || now.current.body !== saved.current.body) return;
    saved.current = { title: note.title, body: note.body }; type(saved.current);
  }, [note.title, note.body]);
  useLayoutEffect(() => { if (editing) { const el = area.current!; el.focus({ preventScroll: true }); el.setSelectionRange(caret.current, caret.current); } }, [editing]);

  const name = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (!note.title && !note.body) name.current!.focus({ preventScroll: true }); }, []);
  const write = (at = body.length) => { caret.current = at; setEditing(true); };
  const lineEnd = (line: number) => body.split('\n').slice(0, line + 1).join('\n').length;
  /** Renaming a note keeps the links to it working. */
  const renamed = () => {
    const to = now.current.title.trim(), from = called.current.trim();
    save(); called.current = now.current.title;
    if (!from || !to || from === to || state().notes.some((n) => n.id !== note.id && n.title.trim().toLowerCase() === from.toLowerCase())) return;
    for (const n of state().notes) if (n.id !== note.id && linksTo(n.body, from)) editNote(n.id, { body: renameLinks(n.body, from, to) });
  };
  const follow = (name: string) => { save(); const hit = state().notes.find((n) => n.title.trim().toLowerCase() === name.toLowerCase()); pick(hit?.id ?? addNote({ title: name, project: note.project })); };
  const ask = () => { const el = area.current; if (!el) return; const m = /\[\[([^[\]\n]{0,80})$/.exec(el.value.slice(0, el.selectionStart)); setAsking(m ? m[1] : null); };
  const hints = asking === null ? [] : s.notes.filter((n) => n.id !== note.id && n.title.trim() && !/[[\]]/.test(n.title) && n.title.toLowerCase().includes(asking.toLowerCase())).slice(0, 6);
  const link = (name: string) => { const el = area.current!, to = el.selectionStart, rest = el.value.slice(to).startsWith(']]') ? 2 : 0; put(el, { from: to - asking!.length, to: to + rest, insert: `${name}]]` }); setAsking(null); };
  const style = (kind: 'heading' | 'list' | 'check' | 'bold' | 'link') => {
    const el = area.current!, a = el.selectionStart, b = el.selectionEnd, v = el.value;
    if (kind === 'bold') { const on = v.slice(a - 2, a) === '**' && v.slice(b, b + 2) === '**'; put(el, on ? { from: a - 2, to: b + 2, insert: v.slice(a, b) } : { from: a, to: b, insert: `**${v.slice(a, b)}**` }); if (!on && a === b) el.setSelectionRange(a + 2, a + 2); }
    else if (kind === 'link') { put(el, { from: a, to: b, insert: '[[' }); ask(); }
    else { const e = format(v, a, b, kind), left = v.length - b; put(el, e); const p = el.value.length - left; el.setSelectionRange(p, p); }
  };
  const key = (e: KeyboardEvent) => {
    const el = area.current!;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (asking !== null) setAsking(null); else el.blur(); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); style('bold'); return; }
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.metaKey || e.ctrlKey) return;
    if (asking !== null && (hints[0] || asking.trim())) { e.preventDefault(); link(hints[0]?.title.trim() ?? asking.trim()); return; }
    const next = el.selectionStart === el.selectionEnd && enter(el.value, el.selectionStart);
    if (next) { e.preventDefault(); put(el, next); }
  };
  const toTask = () => {
    const a = area.current;
    const sel = a ? body.slice(a.selectionStart, a.selectionEnd) : String(getSelection() ?? '');
    const line = sel.trim() || (a ? body.slice(body.lastIndexOf('\n', a.selectionStart - 1) + 1).split('\n')[0] : '');
    const text = plain(line.replace(/\s+/g, ' ')).trim().slice(0, 500);
    if (!text) { say('Click a line in the note first, or select some text.'); return; }
    const p = parseQuick(text, s.today, s.settings.lists);
    addTask({ ...p, project: note.project || '', ...(p.day || p.due ? { remind: s.settings.defaultRemind } : {}) });
    say(`Added “${short(p.title)}”${p.day ? ` for ${relDay(p.day, s.today)}` : p.due ? `, due ${relDay(p.due, s.today)}` : ' with no date'}`);
  };
  const hold = (e: MouseEvent) => e.preventDefault();
  const from = s.notes.filter((n) => n.id !== note.id && linksTo(n.body, title)), tools: [Parameters<typeof style>[0], string, IconName][] = [['heading', 'Heading', 'heading'], ['bold', 'Bold', 'bold'], ['check', 'Checklist', 'list'], ['list', 'Bullet list', 'bullets'], ['link', 'Link to a note', 'link']];
  return (
    <article class="page">
      <div class="page-bar"><button class="quiet page-back" onClick={() => pick('')}><Icon n="left" />Notes</button>
        {editing && <div class="page-tools" role="toolbar" aria-label="Format">{tools.map(([k, name, icon]) => <button key={k} class="icon" title={name} aria-label={name} onMouseDown={hold} onClick={() => style(k)}><Icon n={icon} /></button>)}</div>}
        <span class="grow" />
        <button class="icon" onMouseDown={hold} onClick={toTask} title="Make this line a task" aria-label="Make this line a task"><Icon n="tasks" /></button>
        <button class="icon" aria-pressed={note.pinned} aria-label={note.pinned ? 'Unpin note' : 'Pin note'} title={note.pinned ? 'Unpin' : 'Pin to top'} onClick={() => editNote(note.id, { pinned: !note.pinned })}><Icon n="pin" /></button>
        <button class="icon" aria-label="Delete note" title="Delete" onClick={() => { saved.current = now.current; removeNote({ ...note, title, body }); pick(''); }}><Icon n="trash" /></button></div>
      {asking !== null && <div class="page-hints" role="listbox" aria-label="Notes to link to">{hints.map((n) => <button key={n.id} role="option" aria-selected="false" onMouseDown={hold} onClick={() => link(n.title.trim())}>{n.title}</button>)}{asking.trim() && !hints.some((n) => n.title.trim().toLowerCase() === asking.trim().toLowerCase()) && <button onMouseDown={hold} onClick={() => link(asking.trim())}>New note “{asking.trim()}”</button>}{!hints.length && !asking.trim() && <span class="hint">Type the name of a note</span>}</div>}
      <div class="page-scroll">
        <input ref={name} class="page-title" value={title} maxLength={200} placeholder="Untitled" aria-label="Note title" onInput={(e) => type({ title: e.currentTarget.value })} onBlur={renamed} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); write(0); } }} />
        <div class="page-meta"><ProjectPick s={s} value={note.project} set={(project) => editNote(note.id, { project })} /></div>
        {editing ? <div class="page-write" data-text={body + '\n '}><textarea ref={area} value={body} maxLength={20000} placeholder="Start writing" aria-label="Note" onInput={(e) => { type({ body: e.currentTarget.value }); ask(); }} onKeyDown={key} onSelect={ask}
          onBlur={() => { if (document.activeElement !== area.current) { save(); setAsking(null); setEditing(false); } }} /></div>
          : <div class="page-read" tabIndex={0} aria-label="Note. Press Enter to edit." onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); write(); } }}
            onClick={(e) => { const t = e.target as Element; if (t.closest('a, button') || String(getSelection() ?? '')) return; const l = t.closest<HTMLElement>('[data-line]'); write(l ? lineEnd(+l.dataset.line!) : undefined); }}>
            {body.trim() ? blocks(body).map((b) => <Line key={b.line} b={b} follow={follow} tick={() => { type({ body: toggleLine(now.current.body, b.line) }); save(); }} />) : <>
              <p class="empty">Start writing, or begin with a template:</p>
              <div class="picks">{TEMPLATES.map((x) => <button key={x.name} onClick={() => { type({ body: x.body, ...(now.current.title.trim() ? {} : { title: x.title(s.today) }) }); save(); called.current = now.current.title; }}>{x.name}</button>)}</div></>}
          </div>}
        {from.length > 0 && <div class="page-from"><h2>Linked from</h2>{from.map((n) => <button key={n.id} class="link" onClick={() => pick(n.id)}>{n.title || 'Untitled'}</button>)}</div>}
      </div>
    </article>
  );
}

function Line({ b, follow, tick }: { b: Block; follow: (name: string) => void; tick: () => void }) {
  const words = spans(b.text).map((x, i) => {
    if (x.kind === 'bold') return <strong key={i}>{x.text}</strong>;
    if (x.kind === 'italic') return <em key={i}>{x.text}</em>;
    if (x.kind === 'code') return <code key={i}>{x.text}</code>;
    if (x.kind === 'note') return <button key={i} class="link" onClick={() => follow(x.text)}>{x.text}</button>;
    const href = x.kind === 'link' && webLink(x.url!);
    return href ? <a key={i} href={href} target="_blank" rel="noopener noreferrer">{x.text}</a> : x.text;
  });
  const p = { 'data-line': b.line, class: `ln ${b.kind} d${b.depth} ${b.done ? 'done' : ''}` };
  if (b.kind === 'h1') return <h2 {...p}>{words}</h2>;
  if (b.kind === 'h2') return <h3 {...p}>{words}</h3>;
  if (b.kind === 'h3') return <h4 {...p}>{words}</h4>;
  if (b.kind === 'check') return <div {...p}><button class="tick" role="checkbox" aria-checked={!!b.done} aria-label={b.text || 'Empty item'} onClick={tick}><Icon n="tick" /></button><span>{words}</span></div>;
  if (b.kind === 'li' || b.kind === 'num') return <div {...p}><i aria-hidden="true">{b.mark ?? '•'}</i><span>{words}</span></div>;
  return <div {...p}>{words}</div>;
}
