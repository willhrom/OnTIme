import { useRef, useState } from 'preact/hooks';
import type { Task } from '../../shared/types.ts';
import type { View } from './store.ts';
import { useModal } from './Editor.tsx';
import { TaskRow } from './Views.tsx';
import { openFile } from './Files.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';

export interface Command { name: string; icon: IconName; words?: string; keys?: string; run: () => void }

/** Search and quick actions in one box. */
export function Search({ s, commands, close, open, openNote, openProject, add }: { s: View; openProject: (id: string) => void; commands: Command[]; close: () => void; open: (t: Task) => void; openNote: (id: string) => void; add: (title: string) => void }) {
  const box = useRef<HTMLDialogElement>(null), [q, setQ] = useState('');
  useModal(box);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const actions = commands.filter((c) => has(`${c.name} ${c.words ?? ''}`));
  const tasks = !words.length ? [] : s.tasks.filter((t) => has(`${t.title} ${t.notes} ${t.place ?? ''} ${t.people ?? ''} ${(t.steps ?? []).map((x) => x.text).join(' ')} ${s.settings.lists[t.list] ?? ''}`))
    .sort((a, b) => +a.done - +b.done || (b.day || b.due || '0').localeCompare(a.day || a.due || '0')).slice(0, 30);
  const notes = !words.length ? [] : s.notes.filter((n) => has(`${n.title} ${n.body}`)).slice(0, 10);
  const projects = !words.length ? [] : s.projects.filter((p) => has(`${p.title} ${p.about}`)).slice(0, 6);
  const files = !words.length ? [] : s.files.filter((f) => has(f.name)).slice(0, 6);
  const run = (c: Command) => { close(); c.run(); };
  const move = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>('input, .what, .action')];
    all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  return (
    <dialog ref={box} class="finder" aria-label="Search" onKeyDown={move} onCancel={(e) => { e.preventDefault(); close(); }} onMouseDown={(e) => { if (e.target === box.current) close(); }}>
      <form onSubmit={(e) => { e.preventDefault(); if (tasks[0]) open(tasks[0]); else if (notes[0]) openNote(notes[0].id); else if (actions[0]) run(actions[0]); else if (q.trim()) add(q.trim()); }}>
        <Icon n="search" /><input autofocus value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Search everything, or type a command" aria-label="Search" autocomplete="off" />
        <button type="button" class="icon" aria-label="Close search" onClick={close}><Icon n="x" /></button>
      </form>
      <div class="hits">
        {projects.length > 0 && <section><h3>Projects</h3>{projects.map((p) => <button class="action" key={p.id} onClick={() => openProject(p.id)}><Icon n="folder" /><span>{p.title || 'Untitled project'}</span></button>)}</section>}
        {files.length > 0 && <section><h3>Files</h3>{files.map((f) => <button class="action" key={f.id} onClick={() => void openFile(f)}><Icon n="file" /><span>{f.name}</span></button>)}</section>}
        {tasks.length > 0 && <section><h3>Tasks</h3>{tasks.map((t) => <TaskRow key={t.id} s={s} open={open} date item={{ task: t, kind: t.day || !t.due ? 'plan' : 'due', time: t.time }} />)}</section>}
        {notes.length > 0 && <section><h3>Notes</h3>{notes.map((n) => <button class="action" key={n.id} onClick={() => openNote(n.id)}><Icon n="notes" /><span>{n.title || 'Untitled'}</span></button>)}</section>}
        {actions.length > 0 && <section><h3>Actions</h3>{actions.map((c) => <button class="action" key={c.name} onClick={() => run(c)}><Icon n={c.icon} /><span>{c.name}</span>{c.keys && <kbd>{c.keys}</kbd>}</button>)}</section>}
        {q.trim() && <section><button class="action" onClick={() => add(q.trim())}><Icon n="plus" /><span>Create a task called “{q.trim()}”</span></button></section>}
      </div>
    </dialog>
  );
}
