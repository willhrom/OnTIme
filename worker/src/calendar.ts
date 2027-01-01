import { webLink } from '../../shared/types.ts';
import type { Settings, Task } from '../../shared/types.ts';
import { addDays, localDate, nextDate, zoned } from '../../shared/time.ts';

const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n').replace(/[\x00-\x1f]/g, '');
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const bytes = new TextEncoder();

/** Calendar lines may be at most 75 bytes; longer ones continue after a space. */
function fold(line: string): string {
  let out = '', width = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    if (width + n > 74) { out += '\r\n '; width = 1; }
    out += ch; width += n;
  }
  return out;
}

/** Open tasks as an iCalendar feed: planned days, and deadlines as their own entries. */
export function calendar(tasks: Task[], s: Settings, now: number): string {
  const today = localDate(now, s.tz), since = addDays(today, -60);
  const until = addDays(today, 120);
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OnTime//Planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:OnTime', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  let count = 0;
  const event = (t: Task, kind: string, day: string, time: string, title: string) => {
    if (++count > 5000) return;
    out.push('BEGIN:VEVENT', `UID:${t.id}-${kind}-${day}@ontime`, `DTSTAMP:${stamp(now)}`, `SUMMARY:${text(title)}`);
    if (time) { const at = zoned(day, time, s.tz); out.push(`DTSTART:${stamp(at)}`, `DTEND:${stamp(at + (kind === 'plan' && t.mins ? t.mins : 30) * 60000)}`); }
    else out.push(`DTSTART;VALUE=DATE:${day.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(day, 1).replace(/-/g, '')}`, 'TRANSP:TRANSPARENT');
    const link = webLink(t.link), about = [t.people && `With ${t.people}`, link, t.notes].filter(Boolean).join('\n');
    if (t.place) out.push(`LOCATION:${text(t.place)}`);
    if (link) out.push(`URL:${link}`);
    if (about) out.push(`DESCRIPTION:${text(about)}`);
    out.push('END:VEVENT');
  };
  for (const t of tasks) {
    if (t.done) continue;
    if (t.day) event(t, 'plan', t.day, t.time, t.title);
    if (t.due && t.due !== t.day) event(t, 'due', t.due, t.dueTime, `Due: ${t.title}`);
    const first = t.day || t.due;
    if (t.repeat && first) for (let want = t.monthDay || +first.slice(8), d = nextDate(first, t.repeat, want); d <= until; d = nextDate(d, t.repeat, want)) if (d >= since) event(t, 'plan', d, t.day ? t.time : t.dueTime, t.title);
  }
  out.push('END:VCALENDAR');
  return out.map(fold).join('\r\n') + '\r\n';
}
