import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { COLORS, webLink } from '../../shared/types.ts';
import type { Project, Task } from '../../shared/types.ts';
import type { Draft } from './App.tsx';
import { addMap, addNote, addProject, addTask, editMap, editNote, editProject, newId, removeProject } from './store.ts';
import type { View } from './store.ts';
import { parseQuick } from './quickadd.ts';
import { progress, relDay } from './plan.ts';
import { DatePick, Pick } from './Fields.tsx';
import { Files, fileDrop, uploadAll } from './Files.tsx';
import { NoteItem } from './Notes.tsx';
import { TaskRow } from './Views.tsx';
import { Icon } from './Icon.tsx';

const STATUS = ['Active', 'On hold', 'Finished'];
export const tint = (p: Project) => `l${Math.max(0, p.color - 1) % COLORS.length}`;

/** Which project something belongs to. Hidden until there is a project to choose. */
export function ProjectPick({ s, value, set }: { s: View; value: string; set: (id: string) => void }) {
  if (!s.projects.length) return null;
  const on = s.projectById[value];
  return <Pick plain label="Project" value={on ? value : ''} set={set} show={on ? undefined : 'No project'} options={[{ value: '', label: 'No project' }, ...s.projects.filter((p) => p.status < 2 || p.id === value).map((p) => ({ value: p.id, label: p.title || 'Untitled project', dot: tint(p) }))]} />;
}

export function ProjectRow({ p, s, open }: { p: Project; s: View; open: () => void }) {
  const { done, total } = progress(s.tasks, p.id);
  return <button class={`project ${tint(p)}`} onClick={open}>
    <i class="dot" /><strong>{p.title || 'Untitled project'}</strong><span>{p.status ? STATUS[p.status] : p.due ? `due ${relDay(p.due, s.today)}` : ''}</span><b>{total ? `${done}/${total}` : ''}</b>
    <em class="meter" aria-hidden="true"><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></em></button>;
}

export function Projects({ s, picked, pick, open, create, openNote, openMap }: { s: View; picked: string; pick: (id: string) => void; open: (t: Task) => void; create: (d: Draft) => void; openNote: (id: string) => void; openMap: (id: string) => void }) {
  const p = s.projectById[picked];
  if (p) return <Hub key={p.id} p={p} s={s} back={() => pick('')} {...{ open, create, openNote, openMap }} />;
  const loose = s.files.filter((f) => !s.projectById[f.project]);
  const live = s.projects.filter((x) => x.status < 2), done = s.projects.filter((x) => x.status === 2);
  return (
    <div class="hub-list">
      {live.map((x) => <ProjectRow key={x.id} p={x} s={s} open={() => pick(x.id)} />)}
      {!s.projects.length && <p class="empty">A project keeps its tasks, notes, maps, files and links on one page, and shows how far along you are.</p>}
      <button class="solid" onClick={() => pick(addProject())}>New project</button>
      {done.length > 0 && <details><summary>Finished ({done.length})</summary>{done.map((x) => <ProjectRow key={x.id} p={x} s={s} open={() => pick(x.id)} />)}</details>}
      {loose.length > 0 && <div class="loose"><Files s={s} project="" title="Files without a project" /></div>}
    </div>
  );
}

function Hub({ p, s, back, open, create, openNote, openMap }: { p: Project; s: View; back: () => void; open: (t: Task) => void; create: (d: Draft) => void; openNote: (id: string) => void; openMap: (id: string) => void }) {
  const [text, setText] = useState(''), [all, setAll] = useState(false), [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const title = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (!p.title) title.current?.focus(); }, []);
  const mine = s.tasks.filter((t) => t.project === p.id), when = (t: Task) => [t.day, t.due].filter(Boolean).sort()[0] || '9999';
  const left = mine.filter((t) => !t.done).sort((a, b) => when(a).localeCompare(when(b)) || b.priority - a.priority || a.created - b.created), done = mine.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
  const notes = s.notes.filter((n) => n.project === p.id), maps = s.maps.filter((m) => m.project === p.id);
  const spare = [...s.notes.filter((n) => n.project !== p.id).map((n) => ({ value: n.id, label: n.title || 'Untitled', group: 'Notes' })), ...s.maps.filter((m) => m.project !== p.id).map((m) => ({ value: m.id, label: m.title || 'Untitled map', group: 'Maps' }))];
  const up = (patch: Partial<Project>) => editProject(p.id, patch);
  const row = (t: Task) => <TaskRow key={t.id} s={s} open={open} date inside item={{ task: t, kind: t.day || !t.due ? 'plan' : 'due', time: t.time }} />;
  return (
    <div class={`hub ${tint(p)}`} {...fileDrop((list) => void uploadAll(list, p.id))}>
      <div class="hub-head">
        <button class="quiet hub-back" onClick={back}><Icon n="left" />All projects</button><span class="grow" />
        <Pick plain label="Project color" value={p.color} set={(color) => up({ color })} show="" options={COLORS.map((label, i) => ({ value: i + 1, label, dot: `l${i}` }))} />
        <Pick plain label="Status" value={p.status} set={(status) => up({ status })} options={STATUS.map((label, value) => ({ value, label }))} />
        <button class="icon" title="Delete project" aria-label="Delete project" onClick={() => { back(); removeProject(p); }}><Icon n="trash" /></button>
        <input ref={title} class="hub-title" value={p.title} maxLength={200} placeholder="Name this project" aria-label="Project name" onChange={(e) => up({ title: e.currentTarget.value.trim() })} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <div class="hub-facts"><DatePick plain label="Project due date" value={p.due} empty="No due date" today={s.today} weekStart={s.settings.weekStart} set={(due) => up({ due })} />
          {mine.length > 0 && <><em class="meter" role="img" aria-label={`${done.length} of ${mine.length} tasks done`}><i style={{ width: `${(done.length / mine.length) * 100}%` }} /></em><span>{done.length} of {mine.length} done</span></>}</div>
      </div>
      <section class="hub-main"><h2>Tasks<button class="icon" title="Add with all options" aria-label="Add a task with all options" onClick={() => create({ title: '', project: p.id })}><Icon n="plus" /></button></h2>
        {left.map(row)}
        <form class="addline shown" onSubmit={(e) => { e.preventDefault(); const q = parseQuick(text, s.today, s.settings.lists); if (!q.title) return; addTask({ ...q, project: p.id, ...(q.day || q.due ? { remind: s.settings.defaultRemind } : {}) }); setText(''); }}><input value={text} maxLength={500} placeholder="Add a task, like “Call the printer friday 2pm”" aria-label="Add a task to this project" enterkeyhint="done" autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} /></form>
        {done.length > 0 && <button class="link" onClick={() => setAll(!all)}>{all ? 'Hide' : 'Show'} {done.length} finished</button>}{all && done.slice(0, 100).map(row)}</section>
      <div class="hub-side">
        <section><h2>About</h2><textarea class="hub-about" rows={2} value={p.about} maxLength={5000} placeholder="What is this for? What does done look like?" aria-label="About this project" onChange={(e) => up({ about: e.currentTarget.value })} /></section>
        <section><h2>Notes and maps</h2>
          {notes.map((n) => <NoteItem bare key={n.id} n={n} s={s} open={() => openNote(n.id)} />)}
          {maps.map((m) => <button key={m.id} class="note-item" onClick={() => openMap(m.id)}><strong><span><Icon n="map" />{m.title || 'Untitled map'}</span></strong></button>)}
          <div class="hub-adds"><button onClick={() => openNote(addNote({ project: p.id }))}><Icon n="plus" />Note</button><button onClick={() => openMap(addMap({ title: p.title, project: p.id, nodes: { [newId()]: { x: 0, y: 0, text: p.title || 'Start here', color: p.color, done: false, task: '', doc: '' } } }))}><Icon n="plus" />Map</button>
            {spare.length > 0 && <Pick plain label="Add an existing note or map" value="" show="Add existing" options={spare} set={(id) => (s.maps.some((m) => m.id === id) ? editMap(id, { project: p.id }) : editNote(id, { project: p.id }))} />}</div></section>
        <Files s={s} project={p.id} />
        <section><h2>Links</h2>
          {p.links.map((l, i) => { const href = webLink(l.url); return <div class="hub-link" key={i}>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{l.name || l.url}</a> : <span>{l.name || l.url}</span>}<button class="icon" aria-label={`Remove ${l.name || l.url}`} onClick={() => up({ links: p.links.filter((_, j) => j !== i) })}><Icon n="x" /></button></div>; })}
          {link ? <form class="hub-newlink" onSubmit={(e) => { e.preventDefault(); if (!webLink(link.url)) return; up({ links: [...p.links, { name: link.name.trim(), url: link.url.trim() }] }); setLink(null); }}>
            <input class="field" autofocus ref={(el) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.focus(); } }} inputMode="url" value={link.url} maxLength={2000} placeholder="Web address" aria-label="Web address" onInput={(e) => setLink({ ...link, url: e.currentTarget.value })} /><input class="field" value={link.name} maxLength={100} placeholder="Name (optional)" aria-label="Link name" onInput={(e) => setLink({ ...link, name: e.currentTarget.value })} />
            <div class="go"><button class="solid" disabled={!webLink(link.url)}>Add link</button><button type="button" class="quiet" onClick={() => setLink(null)}>Cancel</button></div></form>
            : p.links.length < 30 && <div class="hub-adds"><button onClick={() => setLink({ name: '', url: '' })}><Icon n="plus" />Link</button></div>}</section>
      </div>
    </div>
  );
}
