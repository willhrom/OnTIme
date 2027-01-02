import { mergeMap, webLink } from '../shared/types.ts';
import { expect, test } from 'vitest';
import crypto from 'node:crypto';
import * as ece from 'http_ece';
import { addMonths, anchor, nextDate, weekStartOf, zoned } from '../shared/time.ts';
import { encrypt, generateVapid, isPushService, vapidHeader } from '../worker/src/push.ts';
import { REMIND, REMIND_MOST, remindWords } from '../web/src/plan.ts';
import { esc, reminderMail } from '../worker/src/mail.ts';
import { calendar } from '../worker/src/calendar.ts';
import { streak, asDoing, isDoing, outline } from '../web/src/plan.ts';
import { DEFAULT_SETTINGS, EMPTY_TASK } from '../shared/types.ts';
import { network } from '../worker/src/index.ts';
import { digits } from '../worker/src/crypto.ts';
import { readOp } from '../worker/src/validate.ts';

const iso = (ms: number) => new Date(ms).toISOString();

test('wall-clock times land on the right instant, including clock changes', () => {
  const la = 'America/Los_Angeles';
  expect(iso(zoned('2027-01-15', '09:00', la))).toBe('2027-01-15T17:00:00.000Z');
  expect(iso(zoned('2027-07-15', '09:00', la))).toBe('2027-07-15T16:00:00.000Z');
  // Clocks jump 02:00 to 03:00 on 14 March 2027.
  expect(iso(zoned('2027-03-14', '01:59', la))).toBe('2027-03-14T09:59:00.000Z');
  expect(iso(zoned('2027-03-14', '03:00', la))).toBe('2027-03-14T10:00:00.000Z');
  expect(iso(zoned('2027-03-14', '02:30', la))).toBe('2027-03-14T10:30:00.000Z');
  expect(iso(zoned('2027-06-01', '00:15', 'Asia/Kolkata'))).toBe('2027-05-31T18:45:00.000Z');
  expect(iso(zoned('2027-06-01', '00:00', 'Pacific/Auckland'))).toBe('2027-05-31T12:00:00.000Z');
});

test('repeats', () => {
  expect(nextDate('2027-01-01', 'weekdays')).toBe('2027-01-04');
  expect(nextDate('2026-12-31', 'daily')).toBe('2027-01-01');
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
  expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
  expect(weekStartOf('2027-01-03', 1)).toBe('2026-12-28');
  expect(weekStartOf('2027-01-03', 0)).toBe('2027-01-03');
});

test('reminders count from the deadline when there is one', () => {
  const s = { tz: 'UTC', morning: '08:00' };
  expect(iso(anchor({ day: '2027-01-01', time: '10:00', due: '2027-01-03', dueTime: '' }, s)!.at)).toBe('2027-01-03T08:00:00.000Z');
  expect(iso(anchor({ day: '2027-01-01', time: '10:00', due: '', dueTime: '' }, s)!.at)).toBe('2027-01-01T10:00:00.000Z');
  expect(anchor({ day: '', time: '', due: '', dueTime: '' }, s)).toBeNull();
  // Due the same day it starts: the start is what you want warning of.
  expect(iso(anchor({ day: '2027-01-03', time: '10:00', due: '2027-01-03', dueTime: '' }, s)!.at)).toBe('2027-01-03T10:00:00.000Z');
  expect(iso(anchor({ day: '2027-01-03', time: '10:00', due: '2027-01-03', dueTime: '17:00' }, s)!.at)).toBe('2027-01-03T17:00:00.000Z');
});

test('any reminder reads naturally', () => {
  expect([0, 1, 45, 60, 90, 120, 1440, 1530, 4320, 10080, 20160].map((m) => remindWords(m, true))).toEqual(['When it starts', '1 min before', '45 min before', '1 hour before', '1 h 30 min before', '2 hours before', '1 day before', '1 day 1 h 30 min before', '3 days before', '1 week before', '2 weeks before']);
  expect(remindWords(0, false)).toBe('That morning');
  expect(Math.max(...REMIND.timed, ...REMIND.allDay)).toBeLessThanOrEqual(REMIND_MOST);
});

test('a device can decrypt the push, and the signature verifies', async () => {
  const device = crypto.createECDH('prime256v1');
  device.generateKeys();
  const auth = crypto.randomBytes(16);
  const body = await encrypt({ endpoint: '', p256dh: device.getPublicKey('base64url'), auth: auth.toString('base64url') }, '{"title":"Zoë’s fête"}');
  const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: device, authSecret: auth.toString('base64url') });
  expect(plain.toString('utf8')).toBe('{"title":"Zoë’s fête"}');

  const keys = await generateVapid();
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(await vapidHeader(keys, 'https://fcm.googleapis.com/x', 'https://a.example'))!;
  const [h, p, sig] = jwt.split('.');
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: keys.jwk.x!, y: keys.jwk.y! }, format: 'jwk' });
  expect(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
  expect(k).toBe(keys.publicKey);
  expect(JSON.parse(Buffer.from(p, 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
});

test('push endpoints are limited to real push services', () => {
  expect(isPushService('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
  expect(isPushService('https://web.push.apple.com/abc')).toBe(true);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evilpush.apple.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x', 'nope'])
    expect(isPushService(bad), bad).toBe(false);
});

test('only web addresses can be opened from a task', () => {
  expect(webLink('zoom.us/j/1')).toBe('https://zoom.us/j/1');
  expect(webLink(' http://a.test/x?y=1 ')).toBe('http://a.test/x?y=1');
  for (const bad of ['', 'room 4', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)//a.b', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', 'java\nscript:x', 'hello']) expect(webLink(bad), bad).toBe('');
});

test('changes are validated', () => {
  const op = (patch: unknown) => readOp({ id: 'abcdef', kind: 'task', key: 'task-1', patch });
  expect(op({ title: 'x', due: '2027-02-28', remind: [0, 60] })).toBeTruthy();
  expect(op({ due: '2027-02-30' })).toBeNull();
  expect(op({ time: '25:00' })).toBeNull();
  expect(op({ title: 'x'.repeat(501) })).toBeNull();
  expect(op({ remind: [-5] })).toBeNull();
  expect((op({ title: 'x', id: 'other', evil: 1 }) as { patch: object }).patch).toEqual({ title: 'x' });
  expect(readOp({ id: 'abcdef', kind: 'settings', patch: { tz: 'Mars/Olympus' } })).toBeNull();
  expect(readOp(null)).toBeNull();
});

test('task text cannot inject HTML into emails', () => {
  expect(esc('<img src=x onerror="a">')).toBe('&lt;img src=x onerror=&quot;a&quot;&gt;');
  expect(reminderMail([{ title: '<script>', when: 'due today' }], '').html).not.toContain('<script>');
});

test('calendar feed', () => {
  const s = { ...DEFAULT_SETTINGS, tz: 'America/Los_Angeles' };
  const now = Date.parse('2027-03-01T12:00:00Z');
  const out = calendar([
    { ...EMPTY_TASK, id: 'aaaaaa', title: 'Gym, then; lunch\nEND:VCALENDAR', day: '2027-03-08', time: '09:00', repeat: 'weekly', notes: 'é'.repeat(100) },
    { ...EMPTY_TASK, id: 'bbbbbb', title: 'Taxes', due: '2027-03-31' },
    { ...EMPTY_TASK, id: 'cccccc', title: 'Finished', day: '2027-03-08', done: true },
  ], s, now);
  expect(out).toContain('SUMMARY:Gym\\, then\\; lunch\\nEND:VCALENDAR');
  expect(out).toContain('DTSTART:20270308T170000Z'); // 9am before the clocks change
  expect(out).toContain('DTSTART:20270315T160000Z'); // 9am after
  expect(out).toContain('SUMMARY:Due: Taxes\r\nDTSTART;VALUE=DATE:20270331\r\nDTEND;VALUE=DATE:20270401');
  expect(out).not.toContain('Finished');
  expect(out.match(/^END:VCALENDAR/gm)).toHaveLength(1);
  for (const line of out.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
});

test('streaks', () => {
  const h = (goal: number, ...days: string[]) => ({ id: 'h', name: '', list: 0, created: 0, goal, log: Object.fromEntries(days.map((d) => [d, 1 as const])) });
  expect(streak(h(7, '2026-12-29', '2026-12-30'), '2026-12-31', 1)).toBe('2 days in a row'); // today is still open
  expect(streak(h(7, '2026-12-28', '2026-12-29'), '2026-12-31', 1)).toBe('');
  expect(streak(h(2, '2026-12-14', '2026-12-20', '2026-12-21', '2026-12-22'), '2026-12-31', 1)).toBe('2 weeks in a row');
});

test('month-end repeats come back to the 31st', () => {
  let d = '2027-01-31'; const seen = [];
  for (let i = 0; i < 4; i++) seen.push((d = nextDate(d, 'monthly', 31)));
  expect(seen).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  expect(nextDate(nextDate(nextDate(nextDate('2028-02-29', 'yearly', 29), 'yearly', 29), 'yearly', 29), 'yearly', 29)).toBe('2032-02-29');
});

test('an old repeating task cannot flood the calendar feed', () => {
  const out = calendar([{ ...EMPTY_TASK, id: 'aaaaaa', title: 'Old', day: '1999-01-01', repeat: 'daily' }], DEFAULT_SETTINGS, Date.parse('2027-03-01T12:00:00Z'));
  expect(out.match(/BEGIN:VEVENT/g)!.length).toBeLessThan(200);
});

test('IPv6 addresses are limited by network, not one by one', () => {
  expect(network('2001:db8:1:2:aaaa::1')).toBe(network('2001:0db8:0001:0002:ffff:1:2:3'));
  expect(network('2001:db8:1:3::1')).not.toBe(network('2001:db8:1:2::1'));
  expect(network('::1')).toBe('0:0:0:0::/64');
  expect(network('203.0.113.9')).toBe('203.0.113.9');
});

test('codes have the right length and spread', () => {
  const all = Array.from({ length: 2000 }, () => digits(8));
  expect(all.every((c) => /^\d{8}$/.test(c))).toBe(true);
  expect(new Set(all).size).toBeGreaterThan(1990);
});

test('two devices can edit one map', () => {
  const card = (text: string) => ({ x: 0, y: 0, text });
  const m = mergeMap('m', undefined, { created: 1, nodes: { aaaaaa: card('A'), bbbbbb: card('B') }, links: { l11111: { a: 'aaaaaa', b: 'bbbbbb', text: 'why' } } });
  const both = mergeMap('m', mergeMap('m', m, { nodes: { aaaaaa: { x: 50 } } }), { nodes: { aaaaaa: { text: 'A2' } } });
  expect(both.nodes.aaaaaa).toMatchObject({ x: 50, text: 'A2', done: false });
  // Removing a card takes its connections along, and a late move can't bring it back.
  const gone = mergeMap('m', mergeMap('m', both, { nodes: { bbbbbb: null } }), { nodes: { bbbbbb: { x: 9 } }, links: { l11111: { text: 'late' } } });
  expect(Object.keys(gone.nodes)).toEqual(['aaaaaa']);
  expect(gone.links).toEqual({});
  expect(m.links.l11111.text).toBe('why');
});

test('a map exports as a nested checklist', () => {
  const n = (text: string, done = false) => ({ x: 0, y: 0, text, color: 1, done, task: '', doc: '' });
  const map = { id: 'm', title: 'Trip', project: '', created: 1, updated: 1, nodes: { a: n('Trip'), b: n('Flights', true), c: n('Budget'), d: n('Alone') }, links: { x: { a: 'a', b: 'b', text: 'first' }, y: { a: 'a', b: 'c', text: '' }, z: { a: 'b', b: 'c', text: 'biggest\ncost' } } };
  expect(outline(map, {})).toBe('Trip\n\n- [ ] Trip\n  - [x] Flights (first)\n    Also connects to Budget: biggest cost\n  - [ ] Budget\n- [ ] Alone\n');
  // A ring of connections has no start, and must still end.
  expect(outline({ ...map, links: { x: { a: 'a', b: 'b', text: '' }, y: { a: 'b', b: 'c', text: '' }, z: { a: 'c', b: 'a', text: '' } } }, {}).split('\n')).toHaveLength(8);
});

test('map changes are validated', () => {
  const op = (patch: unknown) => readOp({ id: 'op123456', kind: 'map', key: 'map12345', patch });
  expect(op({ title: 'T', nodes: { abcdef: { x: 1, y: -2, text: 'hi' }, abcdeg: null } })).toBeTruthy();
  for (const bad of [{ nodes: [] }, { nodes: { abcdef: { x: 'a' } } }, { nodes: { abcdef: { x: 1.5 } } }, { nodes: { abcdef: { evil: 1 } } }, { nodes: { abcdef: { doc: 'http://x.test' } } }, { nodes: { abcdef: { doc: 'file:../x' } } }, { nodes: { abcdef: { text: 'x'.repeat(501) } } }, { nodes: { short: null } }, { links: { abcdef: { a: 'x' } } }, { nodes: JSON.parse('{"__proto__": {"x": 1}}') }, { nodes: { constructor: 5 } },
    { nodes: Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`n${100000 + i}`, null])) }]) expect(op(bad), JSON.stringify(bad).slice(0, 80)).toBeNull();
});

test('a task moves to Doing when its start time comes', () => {
  const t = { ...EMPTY_TASK, id: 't', title: 'x', day: '2027-01-05', time: '09:00' }, at = (x: typeof t, now: string, today = '2027-01-05') => isDoing(x, today, now);
  expect([at(t, '08:59'), at(t, '09:00'), at(t, '23:00'), at(t, '23:00', '2027-01-04'), at(t, '00:01', '2027-01-06')]).toEqual([false, true, true, false, true]);
  expect(at({ ...t, time: '' }, '12:00')).toBe(false);
  expect(at({ ...t, done: true }, '12:00')).toBe(false);
  // Moved back by hand it stays put, until it gets a new time that comes.
  const back = { ...t, ...asDoing(t, false) };
  expect(at(back, '12:00')).toBe(false);
  expect([at({ ...back, time: '14:00' }, '13:00'), at({ ...back, time: '14:00' }, '14:00')]).toEqual([false, true]);
  // Started early by hand.
  expect(at({ ...t, ...asDoing(t, true) }, '07:00')).toBe(true);
});
