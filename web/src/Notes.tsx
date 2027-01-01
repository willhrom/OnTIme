import { useEffect, useRef, useState } from 'preact/hooks';
import type { Note } from '../../shared/types.ts';
import { addNote, addTask, editNote, removeNote, say, short } from './store.ts';
import type { View } from './store.ts';
import { parseQuick } from './quickadd.ts';
import { dateShort, relDay } from './plan.ts';
import { localDate } from '../../shared/time.ts';
import { Icon } from './Icon.tsx';

export function Notes({ s, picked, pick }: { s: View; picked: string; pick: (id: string) => void }) {
  const wide = innerWidth > 760, note = s.notes.find((n) => n.id === picked) ?? (wide ? s.notes[0] : undefined);
  return (
    <div class={`notes ${note ? 'has-note' : ''}`}>
      <div class="note-list">
        <button class="solid" onClick={() => pick(addNote())}>New note</button>
        {s.notes.map((n) => { const d = localDate(n.updated, s.settings.tz); return (
          <button key={n.id} class="note-item" aria-current={note?.id === n.id ? 'true' : undefined} onClick={() => pick(n.id)}>
            <strong>{n.title || 'Untitled'}{n.pinned && <Icon n="pin" />}</strong><span>{relDay(d, s.today) === 'today' ? 'Today' : dateShort(d)}{n.body && `  ${n.body.replace(/\s+/g, ' ').slice(0, 70)}`}</span></button>); })}
        {!s.notes.length && <p class="empty">Meeting notes, ideas, lists. They sync to all your devices.</p>}
      </div>
      {note ? <Page key={note.id} note={note} s={s} back={() => pick('')} /> : <p class="empty note-none">Pick a note, or start a new one.</p>}
    </div>
  );
}

function Page({ note, s, back }: { note: Note; s: View; back: () => void }) {
  const [title, setTitle] = useState(note.title), [body, setBody] = useState(note.body);
  const area = useRef<HTMLTextAreaElement>(null), saved = useRef({ title: note.title, body: note.body }), now = useRef({ title, body });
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
  const toTask = () => {
    const a = area.current!, sel = body.slice(a.selectionStart, a.selectionEnd);
    const line = sel.trim() || body.slice(body.lastIndexOf('\n', a.selectionStart - 1) + 1).split('\n')[0];
    const text = line.replace(/\s+/g, ' ').replace(/^[\s\-*•]*(\[[ x]?\])?\s*/i, '').trim().slice(0, 500);
    if (!text) { say('Put the cursor on a line with some text first.'); return; }
    const p = parseQuick(text, s.today, s.settings.lists);
    addTask({ ...p, ...(p.day || p.due ? { remind: s.settings.defaultRemind } : {}) });
    say(`Added “${short(p.title)}”${p.day ? ` for ${relDay(p.day, s.today)}` : p.due ? `, due ${relDay(p.due, s.today)}` : ' to Unscheduled'}`);
  };
  return (
    <article class="page">
      <div class="page-bar"><button class="quiet page-back" onClick={back}><Icon n="left" />Notes</button><span class="grow" />
        <button class="quiet" onMouseDown={(e) => e.preventDefault()} onClick={toTask} title="Uses the selected text, or the line the cursor is on">Make line a task</button>
        <button class="icon" aria-pressed={note.pinned} aria-label={note.pinned ? 'Unpin note' : 'Pin note'} title={note.pinned ? 'Unpin' : 'Pin to top'} onClick={() => editNote(note.id, { pinned: !note.pinned })}><Icon n="pin" /></button>
        <button class="icon" aria-label="Delete note" title="Delete" onClick={() => { saved.current = now.current; removeNote({ ...note, title, body }); back(); }}><Icon n="trash" /></button></div>
      <input class="page-title" value={title} maxLength={200} placeholder="Untitled" aria-label="Note title" autofocus={!note.title && !note.body} onInput={(e) => type({ title: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); area.current!.focus(); } }} />
      <textarea ref={area} class="page-body" value={body} maxLength={10000} placeholder="Start writing" aria-label="Note" onInput={(e) => type({ body: e.currentTarget.value })} />
    </article>
  );
}
