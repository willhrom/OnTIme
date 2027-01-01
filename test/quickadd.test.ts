import { expect, test } from 'vitest';
import { parseQuick } from '../web/src/quickadd.ts';
const T = '2026-12-31'; // a Thursday
const p = (s: string) => parseQuick(s, T, ['Personal', 'Work', 'Home']);
test('quick add', () => {
  expect(p('Send invoice tomorrow 3pm due mon #work !')).toEqual({ title: 'Send invoice', day: '2027-01-01', time: '15:00', due: '2027-01-04', list: 1, priority: 1 });
  expect(p('Friday report')).toEqual({ title: 'Friday report' });
  expect(p('Buy sun cream')).toEqual({ title: 'Buy sun cream' });
  expect(p('Call mum at 7:30pm')).toEqual({ title: 'Call mum', day: T, time: '19:30' });
  expect(p('Renew passport due 14 feb')).toEqual({ title: 'Renew passport', due: '2027-02-14' });
  expect(p('Pay rent due jan 1 5pm every month')).toEqual({ title: 'Pay rent', due: '2027-01-01', dueTime: '17:00', repeat: 'monthly' });
  expect(p('Water plants every week')).toEqual({ title: 'Water plants', day: T, repeat: 'weekly' });
  expect(p('Standup thu')).toEqual({ title: 'Standup', day: '2027-01-07' });
  expect(p('Plan trip next mon')).toEqual({ title: 'Plan trip', day: '2027-01-04' });
  expect(p('Gym next sat')).toEqual({ title: 'Gym', day: '2027-01-09' });
  expect(p('tomorrow')).toEqual({ title: 'tomorrow' });
  expect(p('Read chapter 12')).toEqual({ title: 'Read chapter 12' });
  expect(p('Buy 2 march 40')).toEqual({ title: 'Buy 2 march 40' });
  expect(p('Write report tomorrow 9am for 1.5h')).toEqual({ title: 'Write report', day: '2027-01-01', time: '09:00', mins: 90 });
  expect(p('Workshop tomorrow 9am to 11:30am')).toEqual({ title: 'Workshop', day: '2027-01-01', time: '09:00', mins: 150 });
  expect(p('Shop for 2 people')).toEqual({ title: 'Shop for 2 people' });
  expect(p('Fix #42')).toEqual({ title: 'Fix #42' });
});
