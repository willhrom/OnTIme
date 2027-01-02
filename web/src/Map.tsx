import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { COLORS, MAP_NODES } from '../../shared/types.ts';
import type { MapNode, MindMap, Task } from '../../shared/types.ts';
import { addMap, addTask, editMap, newId, removeMap, say, setDone, short, state, upload } from './store.ts';
import type { View } from './store.ts';
import { cardDone as isDone, outline } from './plan.ts';
import { parseQuick } from './quickadd.ts';
import { fileDrop, openFile, save } from './Files.tsx';
import { Pick } from './Fields.tsx';
import { Icon } from './Icon.tsx';

type Picked = { kind: 'node' | 'link'; id: string } | null;
type Size = { w: number; h: number };
const hue = (n: MapNode) => `l${n.color ? (n.color - 1) % COLORS.length : 7}`;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function Maps({ s, open, id, setId, openNote }: { s: View; openNote: (id: string) => void; open: (t: Task) => void; id: string; setId: (id: string) => void }) {
  const map = s.maps.find((m) => m.id === id) ?? s.maps[0];
  const start = () => setId(addMap({ nodes: { [newId()]: { x: 0, y: 0, text: '', color: 1, done: false, task: '', doc: '' } } }));
  if (!map) return (
    <div class="map-none"><Icon n="map" /><h2>Map out how things connect</h2><p>Put ideas on cards, draw lines between them, and say how they're related. Then check them off or turn them into tasks.</p><button class="solid" onClick={start}>New map</button></div>);
  return <Canvas key={map.id} map={map} s={s} open={open} start={start} pick={setId} openNote={openNote} />;
}

function Canvas({ map, s, open, start, pick, openNote }: { openNote: (id: string) => void; map: MindMap; s: View; open: (t: Task) => void; start: () => void; pick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null), sizes = useRef<Record<string, Size>>({}), fitted = useRef(false);
  const [cam, setCam] = useState({ x: 0, y: 0, z: 1 }), camRef = useRef(cam);
  camRef.current = cam;
  const blank = Object.entries(map.nodes).length === 1 && !Object.values(map.nodes)[0].text ? Object.keys(map.nodes)[0] : '';
  const [sel, setSel] = useState<Picked>(blank ? { kind: 'node', id: blank } : null), [edit, setEdit] = useState(blank);
  /** Waiting for the card to connect to. */
  const [from, setFrom] = useState('');
  const [move, setMove] = useState<{ id: string; x: number; y: number } | null>(null), [wire, setWire] = useState<{ from: string; x: number; y: number; over: string } | null>(null);
  const [, redraw] = useState(0);
  const node = (id: string): MapNode | undefined => (move?.id === id ? { ...map.nodes[id], x: move.x, y: move.y } : map.nodes[id]);
  const size = (id: string) => sizes.current[id] ?? { w: 140, h: 44 };
  const cur = sel?.kind === 'node' ? map.nodes[sel.id] : undefined, line = sel?.kind === 'link' ? map.links[sel.id] : undefined;

  // Lines meet the cards' edges, so they need the real sizes.
  useLayoutEffect(() => {
    let changed = false;
    box.current!.querySelectorAll<HTMLElement>('.node').forEach((el) => {
      const k = el.dataset.node!, was = sizes.current[k];
      if (was?.w !== el.offsetWidth || was?.h !== el.offsetHeight) { sizes.current[k] = { w: el.offsetWidth, h: el.offsetHeight }; changed = true; }
    });
    if (changed) redraw((n) => n + 1);
  });
  const fit = (least = 0.3) => {
    const ids = Object.keys(map.nodes), r = box.current!.getBoundingClientRect();
    if (!ids.length) { setCam({ x: r.width / 2, y: r.height / 2, z: 1 }); return; }
    const b = bounds(map, size), pad = 44;
    const z = clamp(Math.min((r.width - pad) / (b.x2 - b.x1), (r.height - pad - 70) / (b.y2 - b.y1)), least, 1);
    setCam({ z, x: r.width / 2 - ((b.x1 + b.x2) / 2) * z, y: (r.height - 60) / 2 - ((b.y1 + b.y2) / 2) * z });
  };
  useLayoutEffect(() => { if (!fitted.current) { fitted.current = true; fit(innerWidth < 760 ? 0.72 : 0.3); } }, []);

  /** Screen to map. */
  const at = (cx: number, cy: number) => { const r = box.current!.getBoundingClientRect(), c = camRef.current; return { x: Math.round((cx - r.left - c.x) / c.z), y: Math.round((cy - r.top - c.y) / c.z) }; };
  const zoom = (by: number, cx?: number, cy?: number) => setCam((c) => {
    const r = box.current!.getBoundingClientRect(), px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top, z = clamp(c.z * by, 0.25, 2.5);
    return { z, x: px - ((px - c.x) / c.z) * z, y: py - ((py - c.y) / c.z) * z };
  });
  const full = () => { if (Object.keys(map.nodes).length < MAP_NODES) return false; say(`A map can hold ${MAP_NODES} cards. Start another one for more.`); return true; };
  /** Brings a spot on the map into the clear part of the screen, above the tools and a phone's keyboard. */
  const show = (x: number, y: number) => setCam((c) => { const r = box.current!.getBoundingClientRect(), sx = x * c.z + c.x, sy = y * c.z + c.y; return { ...c, x: c.x + clamp(sx, Math.min(130, r.width / 2), Math.max(r.width - 130, r.width / 2)) - sx, y: c.y + clamp(sy, 40, innerWidth < 760 ? r.height * 0.4 : r.height - 110) - sy }; });
  const add = (x: number, y: number, parent = '', doc = '') => {
    if (full()) return;
    const id = newId();
    editMap(map.id, { nodes: { [id]: { x: clamp(Math.round(x), -50000, 50000), y: clamp(Math.round(y), -50000, 50000), text: doc ? docOf(doc)?.name.slice(0, 500) ?? 'Document' : '', color: (parent && map.nodes[parent]?.color) || (doc ? 7 + 1 : 1), done: false, task: '', doc } }, ...(parent ? { links: { [newId()]: { a: parent, b: id, text: '' } } } : {}) });
    setSel({ kind: 'node', id }); setEdit(doc ? '' : id); show(x, y);
  };
  // ---- documents ----
  const docOf = (ref: string): { name: string; icon: 'notes' | 'file'; go: () => void } | null => {
    const id = ref.slice(5), v = state();
    if (ref.startsWith('note:')) { const n = v.notes.find((x) => x.id === id); return n ? { name: n.title || 'Untitled', icon: 'notes', go: () => openNote(id) } : null; }
    const f = v.fileById[id]; return f ? { name: f.name, icon: 'file', go: () => void openFile(f) } : null;
  };
  const chooser = useRef<HTMLInputElement>(null), target = useRef('');
  const docs = [{ value: 'up', label: 'Upload a file…' }, ...s.files.map((f) => ({ value: `file:${f.id}`, label: f.name, group: 'Files' })), ...s.notes.map((n) => ({ value: `note:${n.id}`, label: n.title || 'Untitled', group: 'Notes' }))];
  /** Puts a document on the chosen card, or on a card of its own. */
  const attach = (ref: string, card: string, x?: number, y?: number) => {
    if (ref === 'up') { target.current = card; chooser.current!.click(); return; }
    if (card) editMap(map.id, { nodes: { [card]: { doc: ref } } }); else { const p = x === undefined ? spot() : { x, y: y! }; add(p.x, p.y, '', ref); }
  };
  const bring = async (list: File[], card: string, x?: number, y?: number) => {
    for (const [i, file] of list.slice(0, 20).entries()) { const id = await upload(file, map.project || ''); if (id) attach(`file:${id}`, i ? '' : card, x, y === undefined ? y : y + i * 76); }
  };
  /** A free place near the middle of the screen. */
  const spot = () => { const r = box.current!.getBoundingClientRect(), p = at(r.left + r.width / 2, r.top + r.height * 0.42), all = Object.values(state().maps.find((m) => m.id === map.id)?.nodes ?? {}); while (all.some((n) => Math.abs(n.x - p.x) < 120 && Math.abs(n.y - p.y) < 84)) p.y += 40; return p; };
  /** A connected card, in the emptiest direction around its parent. */
  const branch = (id: string) => {
    const n = map.nodes[id]; if (!n) return;
    const others = Object.entries(map.nodes).filter(([k]) => k !== id).map(([, o]) => o);
    const spots = [200, 290, 380].flatMap((d) => Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * 2 * Math.PI; return { x: n.x + Math.cos(a) * (d + 50), y: n.y + Math.sin(a) * d * 0.7, d }; }));
    const room = (p: { x: number; y: number; d: number }) => Math.min(260, ...others.map((o) => Math.hypot((o.x - p.x) * 0.8, (o.y - p.y) * 1.7))) - p.d * 0.25;
    const best = spots.reduce((a, b) => (room(b) > room(a) ? b : a));
    add(best.x, best.y, id);
  };
  const connect = (a: string, b: string) => {
    if (a === b) return;
    const has = Object.entries(map.links).find(([, l]) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    const id = has?.[0] ?? newId();
    if (!has) editMap(map.id, { links: { [id]: { a, b, text: '' } } });
    setSel({ kind: 'link', id }); setEdit('');
  };
  const remove = (p: NonNullable<Picked>) => {
    setSel(null); setEdit('');
    if (p.kind === 'link') { const l = map.links[p.id]; editMap(map.id, { links: { [p.id]: null } }); say('Connection removed', 'Undo', () => editMap(map.id, { links: { [p.id]: l } })); return; }
    const n = map.nodes[p.id], lost = Object.fromEntries(Object.entries(map.links).filter(([, l]) => l.a === p.id || l.b === p.id));
    editMap(map.id, { nodes: { [p.id]: null } });
    if (n.text) say(`Removed “${short(n.text)}”`, 'Undo', () => editMap(map.id, { nodes: { [p.id]: n }, links: lost }));
  };
  const tick = (id: string) => { const n = map.nodes[id], t = s.byId[n.task]; if (t) setDone(t, !t.done); else editMap(map.id, { nodes: { [id]: { done: !n.done } } }); };
  const asTask = (n: MapNode) => { const p = parseQuick(n.text.replace(/\s+/g, ' ').trim(), s.today, s.settings.lists); return addTask({ ...p, title: p.title, project: map.project || '', notes: `From the map “${map.title || 'Untitled map'}”`, color: n.color, ...(p.day || p.due ? { remind: s.settings.defaultRemind } : {}) }); };
  const toTask = (id: string) => {
    const n = map.nodes[id]; if (!n.text.trim()) { say('Write something on the card first.'); return; }
    const task = asTask(n);
    editMap(map.id, { nodes: { [id]: { task } } });
    say(`Added “${short(n.text)}” to your tasks`, 'Open', () => { const t = state().byId[task]; if (t) open(t); });
  };
  const allTasks = () => {
    const left = Object.entries(map.nodes).filter(([, n]) => n.text.trim() && !isDone(n, s.byId) && !s.byId[n.task]);
    if (!left.length) { say('Every open card is already a task.'); return; }
    editMap(map.id, { nodes: Object.fromEntries(left.map(([k, n]) => [k, { task: asTask(n) }])) });
    say(`Added ${left.length} ${left.length === 1 ? 'task' : 'tasks'}. Ticking one off also ticks its card.`);
  };

  // ---- dragging, panning, pinching ----
  const fingers = useRef(new Map<number, { x: number; y: number }>()), act = useRef<{ kind: 'pan' | 'node' | 'wire'; id: string; x0: number; y0: number; ox: number; oy: number; far: boolean } | null>(null);
  const live = useRef({ move, wire }); live.current = { move, wire };
  const down = (e: PointerEvent) => {
    const t = e.target as Element;
    if (e.button || t.closest('.map-tools, .map-zoom, textarea')) return;
    const el = t.closest<HTMLElement>('.node'), id = el?.dataset.node ?? '';
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2) { act.current = null; setMove(null); setWire(null); }
    else {
      const kind = t.closest('.wire-from') ? 'wire' : t.closest('.node-tick, .line, .node-doc') ? null : el ? 'node' : 'pan';
      if (kind) act.current = { kind, id, x0: e.clientX, y0: e.clientY, ox: kind === 'pan' ? cam.x : map.nodes[id].x, oy: kind === 'pan' ? cam.y : map.nodes[id].y, far: false };
    }
    if (!t.closest('.node-tick, .line, .node-doc')) box.current!.setPointerCapture(e.pointerId);
  };
  const drag = (e: PointerEvent) => {
    const was = fingers.current.get(e.pointerId); if (!was) return;
    if (fingers.current.size === 2) {
      const other = [...fingers.current].find(([k]) => k !== e.pointerId)![1], before = Math.hypot(was.x - other.x, was.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 10) zoom(now / before, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
      setCam((c) => ({ ...c, x: c.x + (e.clientX - was.x) / 2, y: c.y + (e.clientY - was.y) / 2 }));
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const a = act.current; if (!a) return;
    const dx = e.clientX - a.x0, dy = e.clientY - a.y0;
    if (!a.far && Math.hypot(dx, dy) < 5) return;
    a.far = true;
    if (a.kind === 'pan') setCam((c) => ({ ...c, x: a.ox + dx, y: a.oy + dy }));
    else if (a.kind === 'node') setMove({ id: a.id, x: clamp(Math.round(a.ox + dx / cam.z), -50000, 50000), y: clamp(Math.round(a.oy + dy / cam.z), -50000, 50000) });
    else { const over = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest<HTMLElement>('.node')?.dataset.node).find((k) => k && k !== a.id) ?? ''; setWire({ from: a.id, ...at(e.clientX, e.clientY), over }); }
  };
  const up = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId);
    const a = act.current; act.current = null;
    if (!a) return;
    const { move: m, wire: w } = live.current;
    setMove(null); setWire(null);
    if (e.type !== 'pointerup') return;
    if (a.far) {
      if (a.kind === 'node' && m) { editMap(map.id, { nodes: { [a.id]: { x: m.x, y: m.y } } }); setSel({ kind: 'node', id: a.id }); }
      if (a.kind === 'wire' && w) { if (w.over) connect(a.id, w.over); else add(w.x, w.y, a.id); }
      return;
    }
    if (a.kind === 'wire') { branch(a.id); return; }
    if (a.kind === 'node') {
      if (from) { const f = from; setFrom(''); connect(f, a.id); return; }
      // The first tap picks a card, the next one writes on it.
      if (sel?.kind === 'node' && sel.id === a.id) { setEdit(a.id); show(map.nodes[a.id].x, map.nodes[a.id].y); } else { setSel({ kind: 'node', id: a.id }); setEdit(''); box.current!.querySelector<HTMLElement>(`[data-node="${a.id}"]`)?.focus({ preventScroll: true }); }
      return;
    }
    setSel(null); setEdit(''); setFrom('');
  };
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.004)), e.clientX, e.clientY); else { const k = e.deltaMode ? 20 : 1; setCam((c) => ({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX) * k, y: c.y - (e.shiftKey ? 0 : e.deltaY) * k })); } };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const key = (e: KeyboardEvent) => {
    if (/INPUT|TEXTAREA/.test((e.target as Element).tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    const here = (e.target as HTMLElement).dataset?.node;
    if (e.key === 'Escape') { if (sel || from) { stop(); setSel(null); setFrom(''); } return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { stop(); remove(sel); return; }
    if (!here || !map.nodes[here]) return;
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (step) { stop(); const n = map.nodes[here]; editMap(map.id, { nodes: { [here]: { x: n.x + step[0], y: n.y + step[1] } } }); }
    else if (e.key === 'Enter') { stop(); if (from) { const f = from; setFrom(''); connect(f, here); } else { setSel({ kind: 'node', id: here }); setEdit(here); } }
    else if (e.key === ' ') { stop(); tick(here); }
    else if (e.key === '+') { stop(); branch(here); }
  };
  const docName = (n: MapNode) => (n.doc && docOf(n.doc)?.name) || '';
  const share = async (what: string) => {
    const name = (map.title || 'OnTime map').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'OnTime map';
    try {
      if (what === 'tasks') allTasks();
      else if (what === 'copy') { await navigator.clipboard.writeText(outline(map, s.byId, docName)); say('Copied as text.'); }
      else if (what === 'text') save(new Blob([outline(map, s.byId, docName)], { type: 'text/plain' }), `${name}.txt`);
      else if (what === 'copy-picture') { await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture(map, s.byId, docName) })]); say('Picture copied.'); }
      else save(await picture(map, s.byId, docName), `${name}.png`);
    } catch { say(what.startsWith('copy') ? "Copying didn't work here. Try saving it instead." : "Saving didn't work here. Try copying it instead."); }
  };

  const world = { transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})` };
  const ends = wire && { a: node(wire.from)!, to: wire.over ? node(wire.over)! : wire };
  return (
    <div class="map-wrap" onKeyDown={key}>
      <div class="map-bar">
        <input class="map-title" value={map.title} maxLength={200} placeholder="Name this map" aria-label="Map name" onChange={(e) => editMap(map.id, { title: e.currentTarget.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        {s.maps.length > 1 && <Pick plain label="Switch map" value={map.id} show="Maps" set={pick} options={s.maps.map((m) => ({ value: m.id, label: m.title || 'Untitled map' }))} />}
        <Pick plain label="Export" value="" show="Export" set={(v: string) => void share(v)} options={[{ value: 'picture', label: 'Save as a picture' }, { value: 'copy-picture', label: 'Copy picture' }, { value: 'text', label: 'Save as a text outline' }, { value: 'copy', label: 'Copy text outline' }, { value: 'tasks', label: 'Turn open cards into tasks' }]} />
        <button class="icon" title="New map" aria-label="New map" onClick={start}><Icon n="plus" /></button>
        <button class="icon" title="Delete map" aria-label="Delete map" onClick={() => removeMap(map)}><Icon n="trash" /></button>
      </div>
      <div class={`canvas ${from ? 'linking' : ''}`} ref={box} onScroll={(e) => { e.currentTarget.scrollLeft = e.currentTarget.scrollTop = 0; }} onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} {...fileDrop((list, e) => { const p = at(e.clientX, e.clientY); void bring(list, (e.target as Element).closest<HTMLElement>('.node')?.dataset.node ?? '', p.x, p.y); })}
        onDblClick={(e) => { if (!(e.target as Element).closest('.node, .line, .map-tools, .map-zoom')) { const p = at(e.clientX, e.clientY); add(p.x, p.y); } }}>
        <div class="world" style={world}>
          <svg class="lines-svg" aria-hidden="true">
            {Object.entries(map.links).map(([k, l]) => { const a = node(l.a), b = node(l.b); if (!a || !b) return null; const d = path(a, size(l.a), b, size(l.b)).d; return (
              <g key={k} class={`line ${sel?.kind === 'link' && sel.id === k ? 'on' : ''}`} onClick={() => { setSel({ kind: 'link', id: k }); setEdit(''); }}><path class="hit-line" d={d} /><path class="draw" d={d} /></g>); })}
            {ends && <path class="draft-line" d={path(ends.a, size(wire!.from), ends.to, wire!.over ? size(wire!.over) : { w: 0, h: 0 }).d} />}
          </svg>
          {Object.entries(map.links).map(([k, l]) => { const a = node(l.a), b = node(l.b); if (!a || !b || !l.text) return null; const m = path(a, size(l.a), b, size(l.b)); return (
            <button key={k} class={`line line-text ${sel?.kind === 'link' && sel.id === k ? 'on' : ''}`} style={{ left: `${m.mx}px`, top: `${m.my}px` }} onClick={() => { setSel({ kind: 'link', id: k }); setEdit(''); }}>{l.text}</button>); })}
          {Object.keys(map.nodes).map((k) => { const n = node(k)!, done = isDone(n, s.byId), on = sel?.kind === 'node' && sel.id === k; return (
            <div key={k} data-node={k} tabIndex={0} role="group" aria-label={`${n.text || 'Empty card'}${done ? ', done' : ''}`} style={{ left: `${n.x}px`, top: `${n.y}px` }}
              class={`node ${hue(n)} ${done ? 'done' : ''} ${on ? 'on' : ''} ${move?.id === k ? 'moving' : ''} ${wire?.over === k ? 'target' : ''}`}>
              <button class="tick node-tick" role="checkbox" aria-checked={done} aria-label={`Done: ${n.text}`} tabIndex={-1} onClick={() => tick(k)}><Icon n="tick" /></button>
              {edit === k ? <Write text={n.text} save={(text) => editMap(map.id, { nodes: { [k]: { text } } })} end={(empty) => { setEdit(''); if (empty && !n.doc) remove({ kind: 'node', id: k }); }} /> : <span class="node-text">{n.text || 'Empty card'}</span>}
              {n.doc && (() => { const d = docOf(n.doc); return d ? <button class="node-doc" tabIndex={-1} title={`Open ${d.name}`} onClick={d.go}><Icon n={d.icon} /><span>{d.name === n.text ? 'Open' : d.name}</span></button> : <span class="node-doc lost">Document was deleted</span>; })()}
              {s.byId[n.task] && <span class="node-task" title="Also in your tasks"><Icon n="list" /></span>}
              {on && !from && <button class="wire-from" aria-label="Add a connected card, or drag to another card" title="Click to add a connected card, or drag to another one" tabIndex={-1}><Icon n="plus" /></button>}
            </div>); })}
        </div>
        <div class="map-zoom"><button class="icon" aria-label="Zoom out" onClick={() => zoom(0.8)}><Icon n="minus" /></button><button class="icon" aria-label="Zoom in" onClick={() => zoom(1.25)}><Icon n="plus" /></button><button class="icon" title="Show everything" aria-label="Show everything" onClick={() => fit()}><Icon n="fit" /></button></div>
        <input ref={chooser} type="file" multiple hidden onChange={(e) => { const list = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; void bring(list, target.current); }} />
        {s.uploads.length > 0 && <p class="map-up">Adding {short(s.uploads[0].name)}, {Math.round(s.uploads[0].part * 100)}%</p>}
        <div class="map-tools" role="toolbar" aria-label="Map tools">
          {from ? <><span>Pick the card to connect to</span><button class="quiet" onClick={() => setFrom('')}>Cancel</button></>
            : line ? <><input key={sel!.id} autofocus ref={(el) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.focus({ preventScroll: true }); } }} value={line.text} maxLength={200} placeholder="Explain this connection" aria-label="Explain this connection" onChange={(e) => editMap(map.id, { links: { [sel!.id]: { text: e.currentTarget.value.trim() } } })} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); setSel(null); } }} />
              <button class="icon" title="Remove connection" aria-label="Remove connection" onMouseDown={(e) => e.preventDefault()} onClick={() => remove(sel!)}><Icon n="trash" /></button></>
            : cur ? <>
              <button onClick={() => setFrom(sel!.id)}><Icon n="link" /><span>Connect</span></button>
              {s.byId[cur.task] ? <button onClick={() => open(s.byId[cur.task])}><Icon n="list" /><span>Open task</span></button> : <button onClick={() => toTask(sel!.id)}><Icon n="list" /><span>Make a task</span></button>}
              <Pick plain label="Attach a document" value={cur.doc || ''} show={cur.doc ? 'Document' : 'Attach'} options={cur.doc ? [{ value: '', label: 'Remove document' }, ...docs] : docs} set={(ref) => attach(ref, sel!.id)} />
              <Pick plain label="Color" value={cur.color} set={(color) => editMap(map.id, { nodes: { [sel!.id]: { color } } })} show="" options={COLORS.map((label, i) => ({ value: i + 1, label, dot: `l${i}` }))} />
              <button class="icon" title="Remove card" aria-label="Remove card" onClick={() => remove(sel!)}><Icon n="trash" /></button></>
            : <><button class="lone" onClick={() => { const p = spot(); add(p.x, p.y); }}><Icon n="plus" /><span>Add a card</span></button><Pick plain label="Add a document" value="" show="Add a document" options={docs} set={(ref: string) => attach(ref, '')} /></>}
        </div>
      </div>
    </div>
  );
}

/** Writing on a card. Saves as you pause and when you leave. */
function Write({ text, save, end }: { text: string; save: (t: string) => void; end: (empty: boolean) => void }) {
  const [v, setV] = useState(text), now = useRef(text), saved = useRef(text), ref = useRef<HTMLTextAreaElement>(null);
  const keep = () => { const t = now.current.trim(); if (t !== saved.current) { saved.current = t; save(t); } };
  useLayoutEffect(() => { const el = ref.current!; el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); return keep; }, []);
  useEffect(() => { const t = setTimeout(() => { if (now.current.trim()) keep(); }, 600); return () => clearTimeout(t); }, [v]);
  return <span class="node-write" data-text={v + ' '}><textarea ref={ref} rows={1} value={v} maxLength={500} placeholder="Type an idea" aria-label="Card text" onInput={(e) => { now.current = e.currentTarget.value; setV(now.current); }}
    onBlur={() => { const empty = !now.current.trim(); if (!empty) keep(); else now.current = saved.current; end(empty); }}
    onKeyDown={(e) => { if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const card = e.currentTarget.closest<HTMLElement>('.node'); e.currentTarget.blur(); card?.focus({ preventScroll: true }); } }} /></span>;
}

/** A gentle curve between the edges of two cards, and its middle. */
function path(a: { x: number; y: number }, as: Size, b: { x: number; y: number }, bs: Size) {
  const dx = b.x - a.x, dy = b.y - a.y, flat = Math.abs(dx) * (as.h + bs.h + 40) >= Math.abs(dy) * (as.w + bs.w + 40) * 0.6;
  const p = flat ? { x: a.x + (Math.sign(dx) * as.w) / 2, y: a.y } : { x: a.x, y: a.y + (Math.sign(dy) * as.h) / 2 };
  const q = flat ? { x: b.x - (Math.sign(dx) * bs.w) / 2, y: b.y } : { x: b.x, y: b.y - (Math.sign(dy) * bs.h) / 2 };
  const c1 = flat ? { x: (p.x + q.x) / 2, y: p.y } : { x: p.x, y: (p.y + q.y) / 2 }, c2 = flat ? { x: (p.x + q.x) / 2, y: q.y } : { x: q.x, y: (p.y + q.y) / 2 };
  return { d: `M${p.x} ${p.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${q.x} ${q.y}`, p, q, c1, c2, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 };
}
function bounds(map: MindMap, size: (id: string) => Size) {
  const all = Object.entries(map.nodes).map(([k, n]) => ({ n, s: size(k) }));
  return { x1: Math.min(...all.map(({ n, s }) => n.x - s.w / 2)), x2: Math.max(...all.map(({ n, s }) => n.x + s.w / 2)), y1: Math.min(...all.map(({ n, s }) => n.y - s.h / 2)), y2: Math.max(...all.map(({ n, s }) => n.y + s.h / 2)) };
}

/** Draws the map, as it looks in the current theme, into a PNG. */
async function picture(map: MindMap, byId: Record<string, Task>, docName: (n: MapNode) => string): Promise<Blob> {
  await document.fonts.ready;
  const css = getComputedStyle(document.documentElement), color = (v: string) => css.getPropertyValue(v).trim(), face = getComputedStyle(document.body).fontFamily;
  const c = document.createElement('canvas'), g = c.getContext('2d')!, font = `500 14px ${face}`, LINE = 20, sizes: Record<string, Size> = {}, rows: Record<string, string[]> = {};
  const wrap = (text: string, max: number) => text.split('\n').flatMap((para) => {
    const out: string[] = ['']; 
    for (const w of para.split(/(?<=\s)/)) {
      if (g.measureText(out[out.length - 1] + w.trimEnd()).width <= max) { out[out.length - 1] += w; continue; }
      if (out[out.length - 1]) out.push('');
      for (const ch of w) { if (g.measureText(out[out.length - 1] + ch).width > max) out.push(''); out[out.length - 1] += ch; }
    }
    return out;
  });
  g.font = font;
  for (const [k, n] of Object.entries(map.nodes)) { rows[k] = wrap((n.text || 'Empty card') + (docName(n) && docName(n) !== n.text ? `\n(${docName(n)})` : ''), 180); sizes[k] = { w: Math.max(...rows[k].map((r) => g.measureText(r.trimEnd()).width)) + 52, h: rows[k].length * LINE + 22 }; }
  const b = Object.keys(map.nodes).length ? bounds(map, (k) => sizes[k]) : { x1: 0, x2: 200, y1: 0, y2: 60 }, pad = 48, top = map.title ? 46 : 0;
  const w = Math.max(b.x2 - b.x1, 240) + pad * 2, h = b.y2 - b.y1 + pad * 2 + top, k = Math.min(2, 8000 / Math.max(w, h));
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
  g.scale(k, k); g.fillStyle = color('--paper'); g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
  if (map.title) { g.fillStyle = color('--ink'); g.font = `600 21px ${face}`; g.fillText(map.title, pad, pad - 4, w - pad * 2); }
  g.translate(pad - b.x1, pad + top - b.y1);
  const lines = Object.values(map.links).map((l) => ({ l, p: path(map.nodes[l.a], sizes[l.a], map.nodes[l.b], sizes[l.b]) }));
  g.strokeStyle = color('--box'); g.lineWidth = 1.75;
  for (const { p } of lines) { g.beginPath(); g.moveTo(p.p.x, p.p.y); g.bezierCurveTo(p.c1.x, p.c1.y, p.c2.x, p.c2.y, p.q.x, p.q.y); g.stroke(); }
  for (const [id, n] of Object.entries(map.nodes)) {
    const s = sizes[id], x = n.x - s.w / 2, y = n.y - s.h / 2, hueColor = color(`--${hue(n)}`), done = isDone(n, byId);
    g.beginPath(); g.roundRect(x, y, s.w, s.h, 11); g.fillStyle = color('--paper'); g.fill(); g.globalAlpha = 0.14; g.fillStyle = hueColor; g.fill(); g.globalAlpha = 1; g.strokeStyle = hueColor; g.lineWidth = 1.5; g.stroke();
    g.beginPath(); g.roundRect(x + 11, y + 13, 16, 16, 5); if (done) { g.fillStyle = hueColor; g.fill(); } g.stroke();
    if (done) { g.beginPath(); g.moveTo(x + 15, y + 21.5); g.lineTo(x + 18, y + 24.5); g.lineTo(x + 23.5, y + 18); g.strokeStyle = color('--paper'); g.lineWidth = 2; g.stroke(); }
    g.fillStyle = color(done ? '--soft' : '--ink'); g.font = font;
    rows[id].forEach((r, i) => g.fillText(r.trimEnd(), x + 37, y + 21.5 + i * LINE));
  }
  g.font = `400 12.5px ${face}`;
  for (const { l, p } of lines) if (l.text) {
    const t = wrap(l.text, 150), tw = Math.max(...t.map((r) => g.measureText(r.trimEnd()).width)), th = t.length * 17;
    g.fillStyle = color('--paper'); g.beginPath(); g.roundRect(p.mx - tw / 2 - 6, p.my - th / 2 - 2, tw + 12, th + 4, 6); g.fill();
    g.fillStyle = color('--soft'); g.textAlign = 'center'; t.forEach((r, i) => g.fillText(r.trimEnd(), p.mx, p.my - th / 2 + 8.5 + i * 17)); g.textAlign = 'start';
  }
  return new Promise((done, fail) => c.toBlob((x) => (x ? done(x) : fail(new Error('No picture'))), 'image/png'));
}
