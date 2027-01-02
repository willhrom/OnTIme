/** The small part of Markdown that notes use. Notes stay plain text; this only reads it. */
export interface Block { line: number; kind: 'h1' | 'h2' | 'h3' | 'p' | 'check' | 'li' | 'num' | 'quote' | 'rule' | 'gap'; text: string; depth: number; done?: boolean; mark?: string }
export function blocks(body: string): Block[] {
  return body.split('\n').map((raw, line) => {
    const lead = /^\s*/.exec(raw)![0].replace(/\t/g, '  ').length, s = raw.trim(), b = (kind: Block['kind'], text = '', more = {}): Block => ({ line, kind, text, depth: 0, ...more }), depth = Math.min(4, Math.floor(lead / 2));
    let m: RegExpExecArray | null;
    if (!s) return b('gap');
    if ((m = /^(#{1,3})\s+(.*)$/.exec(s))) return b(`h${m[1].length}` as 'h1', m[2]);
    if (/^(-{3,}|\*{3,})$/.test(s)) return b('rule');
    if ((m = /^[-*]\s+\[([ xX]?)\]\s*(.*)$/.exec(s))) return b('check', m[2], { depth, done: m[1].toLowerCase() === 'x' });
    if ((m = /^[-*]\s+(.*)$/.exec(s))) return b('li', m[1], { depth });
    if ((m = /^(\d{1,4})[.)]\s+(.*)$/.exec(s))) return b('num', m[2], { depth, mark: `${m[1]}.` });
    if ((m = /^>\s?(.*)$/.exec(s))) return b('quote', m[1]);
    return b('p', s);
  });
}
export interface Span { kind: 'text' | 'bold' | 'italic' | 'code' | 'note' | 'link'; text: string; url?: string }
export function spans(text: string): Span[] {
  const re = /\[\[([^[\]\n]{1,200})\]\]|\[([^[\]\n]{1,200})\]\(([^()\s]{1,2000})\)|\b(https?:\/\/[^\s<>"]{1,2000}[^\s<>".,;:!?)\]'])|\*\*([^*\n]{1,500})\*\*|`([^`\n]{1,500})`|\*([^*\s][^*\n]{0,500})\*/g, out: Span[] = [];
  let at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    out.push(m[1] ? { kind: 'note', text: m[1].trim() } : m[2] ? { kind: 'link', text: m[2], url: m[3] } : m[4] ? { kind: 'link', text: m[4], url: m[4] } : m[5] ? { kind: 'bold', text: m[5] } : m[6] ? { kind: 'code', text: m[6] } : { kind: 'italic', text: m[7] });
    at = re.lastIndex;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}
/** One line of plain words, for lists and search results. */
export const plain = (body: string) => blocks(body).map((b) => spans(b.text).map((s) => s.text).join('')).filter(Boolean).join('  ');
export const toggleLine = (body: string, line: number) => body.split('\n').map((l, i) => (i === line ? l.replace(/\[([ xX]?)\]/, (_, x) => (x.trim() ? '[ ]' : '[x]')) : l)).join('\n');

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const linksTo = (body: string, title: string) => !!title.trim() && [...body.matchAll(/\[\[([^[\]\n]{1,200})\]\]/g)].some((m) => same(m[1], title));
export const renameLinks = (body: string, from: string, to: string) => body.replace(/\[\[([^[\]\n]{1,200})\]\]/g, (all, t) => (same(t, from) ? `[[${to}]]` : all));

const MARK = /^(\s*)((?:[-*]\s+\[[ xX]?\]\s?)|(?:[-*]\s+)|(?:\d{1,4}[.)]\s+)|(?:>\s?)|(?:#{1,3}\s+))?/;
/** What Enter should do: carry a list on, or end it on an empty item. Null means a plain new line. */
export function enter(text: string, pos: number): { from: number; to: number; insert: string } | null {
  const from = text.lastIndexOf('\n', pos - 1) + 1, line = text.slice(from, pos), m = MARK.exec(line)!, mark = m[2] ?? '';
  if (!mark || /^#|^>/.test(mark)) return null;
  if (!line.slice(m[0].length).trim()) return { from, to: pos, insert: '' };
  const n = /^(\d+)([.)])/.exec(mark);
  return { from: pos, to: pos, insert: `\n${m[1]}${n ? `${+n[1] + 1}${n[2]} ` : /\[/.test(mark) ? '- [ ] ' : '- '}` };
}
/** Turns the chosen lines into a heading, list or checklist, or back into plain text. */
export function format(text: string, a: number, b: number, kind: 'heading' | 'list' | 'check'): { from: number; to: number; insert: string } {
  const from = text.lastIndexOf('\n', a - 1) + 1, end = text.indexOf('\n', b), to = end < 0 ? text.length : end, lines = text.slice(from, to).split('\n');
  const want = { heading: '## ', list: '- ', check: '- [ ] ' }[kind], is = (l: string) => { const m = MARK.exec(l)![2] ?? ''; return kind === 'heading' ? /^#/.test(m) : kind === 'check' ? /\[/.test(m) : /^[-*]\s+$/.test(m); };
  const off = lines.every((l) => is(l) || (!l.trim() && lines.length > 1));
  return { from, to, insert: lines.map((l) => { if (!l.trim() && lines.length > 1) return l; const m = MARK.exec(l)!; return m[1] + (off ? '' : want) + l.slice(m[0].length); }).join('\n') };
}
