import { EMPTY_TASK } from '../../shared/types.ts';
import type { MindMap, Project, StoredFile } from '../../shared/types.ts';
import type { Habit, Note, Task } from '../../shared/types.ts';
import { addDays, weekday, weekStartOf, zoned } from '../../shared/time.ts';
import { state } from './store.ts';

/** A believable week for looking around without an account. */
export function sample(): Task[] {
  const today = state().today, w = weekStartOf(today, 1);
  const d = (n: number) => addDays(w, n);
  const list: Partial<Task>[] = [
    { title: 'Water the plants', day: d(0), repeat: 'weekly', list: 2 },
    { title: 'Team planning', day: d(0), time: '10:00', list: 1, mins: 60 },
    { title: 'Draft the budget', project: 'demo-proj-1', day: d(1), time: '13:30', mins: 120, due: d(4), dueTime: '17:00', list: 1, priority: 1, remind: [1440, 60], notes: 'Use last quarter as the starting point.\nAsk Priya about travel costs.', steps: [{ text: 'Pull last quarter’s numbers', done: true }, { text: 'Fill in travel', done: true }, { text: 'Send to Priya', done: true }] },
    { title: 'Pick up dry cleaning', day: d(1), list: 3 },
    { title: 'Dentist', day: d(2), time: '08:30', mins: 45, color: 6, list: 4, remind: [60] },
    { title: 'Call the landlord', day: d(2), list: 0 },
    { title: 'Morning run', day: today, time: '07:00', list: 4, mins: 45, repeat: 'weekly' },
    { title: 'Review slides with Sam', project: 'demo-proj-1', day: today, time: '11:00', list: 1, mins: 90, place: 'Room 4, second floor', people: 'Sam', doing: true, steps: [{ text: 'Check the numbers on slide 4', done: true }, { text: 'Cut the intro', done: false }, { text: 'Export as PDF', done: false }] },
    { title: 'Send birthday card to Mum', day: today, due: addDays(today, 2), list: 0, priority: 1 },
    { title: 'Order printer ink', day: today, list: 3, mins: 15 },
    { title: 'Write the project update', project: 'demo-proj-1', color: 4, day: today, time: '14:00', list: 1, mins: 120, due: addDays(today, 1), doing: true },
    { title: 'Call with the supplier', day: today, time: '15:00', list: 1, mins: 30 },
    { title: 'Swim', day: d(4), time: '18:00', list: 4, mins: 60 },
    { title: 'Fix the kitchen shelf', project: 'demo-proj-2', day: d(5), list: 2 },
    { title: 'Lunch with Ines', day: d(5), time: '12:30', list: 0, mins: 90 },
    { title: 'Plan next week', day: d(6), time: '17:00', mins: 60, color: 9, list: 0, repeat: 'weekly' },
    { title: 'Renew passport', due: addDays(today, 12), list: 0, remind: [10080] },
    { title: 'Car insurance', due: addDays(today, 6), list: 2, remind: [1440] },
    { title: 'Read the lease', list: 2 }, { title: 'Find a new desk lamp', list: 3 }, { title: 'Book flights for May', list: 0 },
  ];
  const tz = state().settings.tz;
  const now: Task[] = list.map((t, i) => { const done = !!t.day && t.day < today; return { ...EMPTY_TASK, title: '', ...t, id: `demo-${i}`, created: i, done, doneAt: done ? zoned(t.day!, '16:00', tz) : 0 }; });
  // Some finished history, so the insights have something to show.
  const past = ['Send the invoice', 'Tidy the desk', 'Reply to Marta', 'Book the car service', 'Check the contract', 'Buy groceries'];
  for (let n = 1; n < 50; n++) for (let k = 0; k < [1, 3, 4, 2, 5, 3, 0][weekday(addDays(today, -n))] - (n > 24 ? 1 : 0); k++) {
    const day = addDays(today, -n), i = n * 7 + k;
    now.push({ ...EMPTY_TASK, id: `past-${i}`, title: past[i % past.length], list: [1, 0, 1, 2, 3, 1, 4][i % 7], due: i % 3 || n < 4 ? '' : addDays(day, i % 5 ? 0 : -1), done: true, doneAt: zoned(day, '15:00', tz), created: 0 });
  }
  return now;
}

export function habits(): Habit[] {
  const today = state().today;
  const make = (name: string, list: number, goal: number, ago: number[]): Habit => ({
    id: `habit-${name}`, name, list, goal, created: list, log: Object.fromEntries(ago.map((n) => [addDays(today, -n), 1])),
  });
  return [
    make('Read 20 minutes', 0, 7, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    make('Stretch', 4, 7, [1, 2, 3, 5]),
    make('Practise Spanish', 1, 4, [1, 2, 7, 8, 10, 12, 14, 15, 17, 18]),
  ];
}

export function notes(): Note[] {
  const at = Date.now();
  return [
    { id: 'demo-note-1', title: 'Project kickoff', project: 'demo-proj-1', pinned: true, created: 1, updated: at - 36e5, body: '**Goal:** launch the new booking page by the end of February.\n\n## Decisions\n- Keep the old page live for two weeks\n- Sam owns the copy, Priya owns testing\n\n## To do\n- [x] Send Sam the brand guide\n- [ ] Book a room for the review next tue 2pm\n- [ ] Ask legal about the refund wording\n\nSee also [[Books to read]]' },
    { id: 'demo-note-2', title: 'Books to read', project: '', pinned: false, created: 2, updated: at - 2 * 864e5, body: 'Ask Ines which one to start with.' },
    { id: 'demo-note-3', title: 'Flat measurements', project: 'demo-proj-2', pinned: false, created: 3, updated: at - 9 * 864e5, body: '## Rooms\nLiving room 4.2 x 3.6 m\nHallway 1.1 m wide\nKitchen shelf 90 cm' },
  ];
}

export function maps(): MindMap[] {
  const n = (x: number, y: number, text: string, color: number, done = false, doc = '') => ({ x, y, text, color, done, task: '', doc });
  return [{
    id: 'demo-map-1', title: 'Booking page launch', project: 'demo-proj-1', created: 1, updated: Date.now() - 864e5,
    nodes: { launch: n(0, 0, 'Launch the new booking page', 1), copy00: n(-290, -130, 'Write the copy', 4, true, 'note:demo-note-1'), testing: n(290, -130, 'Test on phones', 3), refund: n(-290, 130, 'Refund wording', 2), budget: n(290, 130, 'Ad budget', 9, false, 'file:demo-file-1'), mailing: n(0, 230, 'Email past guests', 5) },
    links: { link01: { a: 'launch', b: 'copy00', text: 'Sam owns this' }, link02: { a: 'launch', b: 'testing', text: 'needs two weeks' }, link03: { a: 'launch', b: 'refund', text: '' }, link04: { a: 'launch', b: 'budget', text: 'decides the date' }, link05: { a: 'launch', b: 'mailing', text: '' }, link06: { a: 'budget', b: 'mailing', text: 'cheaper than ads' } },
  }];
}
export function projects(): Project[] {
  const p = { about: '', status: 0, due: '', links: [], created: 1, updated: 1 };
  return [
    { ...p, id: 'demo-proj-1', title: 'Booking page launch', about: 'A faster way for guests to book, live before the spring season.', color: 2, due: addDays(state().today, 41), links: [{ name: 'Design file', url: 'https://example.com/design' }] },
    { ...p, id: 'demo-proj-2', title: 'Flat makeover', about: '', color: 3, created: 2 },
  ];
}
export function files(): StoredFile[] { return [{ id: 'demo-file-1', name: 'Launch budget.txt', size: 22, project: 'demo-proj-1', created: 1, updated: 1 }]; }
