import { useEffect, useRef, useState } from 'preact/hooks';
import type { StoredFile } from '../../shared/types.ts';
import { download, editFile, removeFile, say, short, upload } from './store.ts';
import type { View } from './store.ts';
import { Pick } from './Fields.tsx';
import { Icon } from './Icon.tsx';

export const fileSize = (n: number) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);

/** Goes by the name, never by what the file says it is. Only plain pictures are ever shown inside the app. */
const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const TYPES: Record<string, string> = { ...PICTURES, pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', mp3: 'audio/mpeg', mp4: 'video/mp4' };
const ending = (name: string) => name.split('.').pop()!.toLowerCase();

/** Phones get their share sheet, computers a download. */
export async function save(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  say(`Saved ${name} to your downloads.`);
}

let show: ((v: { file: StoredFile; blob: Blob }) => void) | null = null;
/** Pictures open here. Anything else is saved, to open in the app made for it. */
export async function openFile(f: StoredFile) {
  if (f.size > 3e6) say(`Getting “${short(f.name)}”…`);
  try {
    const blob = new Blob([await download(f)], { type: TYPES[ending(f.name)] ?? 'application/octet-stream' });
    if (PICTURES[ending(f.name)] && show) show({ file: f, blob }); else await save(blob, f.name);
  } catch (e) { say(`Couldn't open “${short(f.name)}”. ${(e as Error).message}`); }
}

/** Sits once at the top of the app and shows the picture that was opened. */
export function Viewer() {
  const [v, setV] = useState<{ file: StoredFile; blob: Blob; url: string } | null>(null), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { show = (x) => setV({ ...x, url: URL.createObjectURL(x.blob) }); return () => { show = null; }; }, []);
  useEffect(() => { if (!v) return; ref.current!.showModal(); return () => URL.revokeObjectURL(v.url); }, [v]);
  if (!v) return null;
  return <dialog ref={ref} class="viewer" aria-label={v.file.name} onClose={() => setV(null)} onMouseDown={(e) => { if (e.target === ref.current) setV(null); }}>
    <header><span>{v.file.name}</span><button class="quiet" onClick={() => void save(v.blob, v.file.name)}>Save a copy</button><button class="icon" aria-label="Close" onClick={() => setV(null)}><Icon n="x" /></button></header>
    <img src={v.url} alt={v.file.name} onError={() => { setV(null); say("That picture can't be shown."); }} /></dialog>;
}

export async function uploadAll(list: File[], project: string) { for (const f of list.slice(0, 20)) await upload(f, project); if (list.length > 20) say('Added the first 20 files. Add the rest in another go.'); }

const carries = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
/** Lets part of the page take files dragged in from the computer. */
export const fileDrop = (take: (list: File[], e: DragEvent) => void) => ({
  onDragOver: (e: DragEvent) => { if (carries(e)) { e.preventDefault(); (e.currentTarget as Element).classList.add('dropping'); } },
  onDragLeave: (e: DragEvent) => { const el = e.currentTarget as Element; if (!el.contains(e.relatedTarget as Node)) el.classList.remove('dropping'); },
  onDrop: (e: DragEvent) => { if (!carries(e)) return; e.preventDefault(); (e.currentTarget as Element).classList.remove('dropping'); take([...e.dataTransfer!.files], e); },
});
// Dropped anywhere else, a file would replace the app with itself.
for (const k of ['dragover', 'drop'] as const) addEventListener(k, (e) => { if (carries(e) && !e.defaultPrevented) { e.preventDefault(); e.dataTransfer!.dropEffect = 'none'; } });

export function Files({ s, project, title = 'Files' }: { s: View; project: string; title?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const mine = s.files.filter((f) => (project ? f.project === project : !s.projectById[f.project])), coming = s.uploads.filter((u) => u.project === project);
  return (
    <section><h2>{title}</h2>
      {mine.map((f) => <FileRow key={f.id} f={f} s={s} />)}
      {coming.map((u) => <div class="file-up" key={u.id}>Adding {u.name}<em class="meter"><i style={{ width: `${Math.max(4, u.part * 100)}%` }} /></em></div>)}
      {project && <div class="hub-adds"><button onClick={() => input.current!.click()}><Icon n="plus" />File</button><span class="hint narrow-off">or drop files here</span>
        <input ref={input} type="file" multiple hidden aria-label="Choose files" onChange={(e) => { const list = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; void uploadAll(list, project); }} /></div>}
    </section>
  );
}

function FileRow({ f, s }: { f: StoredFile; s: View }) {
  const [state, set] = useState<'' | 'name' | 'delete'>('');
  if (state === 'delete') return <div class="file-gone"><span>Delete “{f.name}” for good?</span><button class="quiet danger" onClick={() => removeFile(f)}>Delete</button><button class="quiet" onClick={() => set('')}>Keep</button></div>;
  const places = [...s.projects.filter((p) => p.id !== f.project && p.status < 2).map((p) => ({ value: `to:${p.id}`, label: p.title || 'Untitled project', group: 'Move to' }))];
  return (
    <div class="file">
      {state === 'name' ? <input class="field" ref={(el) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.focus(); el.setSelectionRange(0, f.name.lastIndexOf('.') > 0 ? f.name.lastIndexOf('.') : f.name.length); } }} defaultValue={f.name} maxLength={200} aria-label="File name"
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = f.name; e.currentTarget.blur(); } }} onBlur={(e) => { const name = e.currentTarget.value.trim(); if (name && name !== f.name) editFile(f.id, { name }); set(''); }} />
        : <button class="file-open" title={f.name} onClick={() => void openFile(f)}><Icon n="file" /><span>{f.name}</span><small>{fileSize(f.size)}</small></button>}
      <Pick plain label={`More for ${f.name}`} value="" show="" options={[{ value: 'save', label: 'Save a copy' }, { value: 'name', label: 'Rename' }, { value: 'delete', label: 'Delete' }, ...places]}
        set={(v: string) => { if (v.startsWith('to:')) editFile(f.id, { project: v.slice(3) }); else if (v === 'save') void download(f).then((b) => save(new Blob([b], { type: TYPES[ending(f.name)] }), f.name), (e) => say((e as Error).message)); else set(v as 'name' | 'delete'); }} />
    </div>
  );
}
