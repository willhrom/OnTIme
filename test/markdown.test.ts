import { expect, test } from 'vitest';
import { blocks, enter, format, linksTo, plain, renameLinks, spans, toggleLine } from '../web/src/markdown.ts';

test('notes are read as headings, lists and checklists', () => {
  expect(blocks('# A\n## B\n- [ ] c\n  - [x] d\n- e\n3. f\n\n> g\n---\nh').map((b) => [b.kind, b.text, b.depth, b.done])).toEqual([
    ['h1', 'A', 0, undefined], ['h2', 'B', 0, undefined], ['check', 'c', 0, false], ['check', 'd', 1, true], ['li', 'e', 0, undefined], ['num', 'f', 0, undefined], ['gap', '', 0, undefined], ['quote', 'g', 0, undefined], ['rule', '', 0, undefined], ['p', 'h', 0, undefined]]);
  expect(spans('see [[Trip]] and **bold** or *it*, [x](a.test) https://a.test/b.').map((s) => `${s.kind}:${s.text}`)).toEqual(['text:see ', 'note:Trip', 'text: and ', 'bold:bold', 'text: or ', 'italic:it', 'text:, ', 'link:x', 'text: ', 'link:https://a.test/b', 'text:.']);
  expect(spans('2 * 3 * 4 <b>x</b>')).toEqual([{ kind: 'text', text: '2 * 3 * 4 <b>x</b>' }]);
  expect(plain('## To do\n- [ ] Call **Ann**')).toBe('To do  Call Ann');
  expect(toggleLine('a\n- [ ] b\n- [x] c', 1)).toBe('a\n- [x] b\n- [x] c');
  expect(toggleLine('- [ ] b\n- [x] c', 1)).toBe('- [ ] b\n- [ ] c');
});
test('Enter carries lists on and ends them', () => {
  expect(enter('- [x] a', 7)).toEqual({ from: 7, to: 7, insert: '\n- [ ] ' });
  expect(enter('x\n  2. b', 8)).toEqual({ from: 8, to: 8, insert: '\n  3. ' });
  expect(enter('- a\n- ', 6)).toEqual({ from: 4, to: 6, insert: '' });
  expect(enter('plain', 5)).toBeNull();
  expect(enter('## head', 7)).toBeNull();
});
test('formatting toggles whole lines', () => {
  expect(format('a\nb', 0, 3, 'check').insert).toBe('- [ ] a\n- [ ] b');
  expect(format('- [ ] a\n- [x] b', 0, 15, 'check').insert).toBe('a\nb');
  expect(format('- a', 1, 1, 'heading').insert).toBe('## a');
  expect(format('', 0, 0, 'list').insert).toBe('- ');
});
test('links between notes survive a rename', () => {
  expect(linksTo('see [[trip ]]', 'Trip')).toBe(true);
  expect(linksTo('see [[]]', '')).toBe(false);
  expect(renameLinks('[[Trip]] [[trip]] [[Other]]', 'Trip', '$& Italy')).toBe('[[$& Italy]] [[$& Italy]] [[Other]]');
});
test('odd or huge notes stay quick', () => {
  for (const s of ['**'.repeat(10000), '[['.repeat(10000), '`'.repeat(20000), 'https://'.repeat(2500), '*a '.repeat(6600), '- [ '.repeat(4000)]) { const t = Date.now(); blocks(s); spans(s); linksTo(s, 'x'); expect(Date.now() - t, s.slice(0, 6)).toBeLessThan(1500); }
});
