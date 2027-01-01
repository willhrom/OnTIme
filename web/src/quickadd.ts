import type { Repeat, TaskPatch } from '../../shared/types.ts';
import { addDays, weekday } from '../../shared/time.ts';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)';
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE = `(?:today|tonight|tomorrow|tmrw|(?:next |on )?${DAY}|in \\d{1,3} (?:days?|weeks?)|(?:on )?${MONTH} \\d{1,2}(?:st|nd|rd|th)?|(?:on )?\\d{1,2}(?:st|nd|rd|th)? ${MONTH}|\\d{4}-\\d\\d-\\d\\d)`;
const TIME = '(?:(?:at |by )?(?:\\d{1,2}(?::[0-5]\\d)? ?[ap]m|(?:[01]?\\d|2[0-3]):[0-5]\\d)|at noon|noon)';

function readDate(s: string, today: string): string {
  s = s.toLowerCase().replace(/^on /, '');
  if (s === 'today' || s === 'tonight') return today;
  if (s === 'tomorrow' || s === 'tmrw') return addDays(today, 1);
  let m = /^in (\d+) (day|week)/.exec(s);
  if (m) return addDays(today, +m[1] * (m[2] === 'week' ? 7 : 1));
  if (/^\d{4}-/.test(s)) return s;
  m = /(\d{1,2})/.exec(s);
  if (m) {
    const month = MONTHS.findIndex((x) => new RegExp(`\\b${x}`).test(s)) + 1, day = +m[1];
    const make = (y: number) => {
      const d = new Date(Date.UTC(y, month - 1, day));
      return d.getUTCMonth() === month - 1 && day > 0 ? d.toISOString().slice(0, 10) : '';
    };
    const y = +today.slice(0, 4), here = make(y);
    return here && here >= today ? here : make(y + 1);
  }
  const next = s.startsWith('next '), want = DAYS.findIndex((d) => d.startsWith(s.replace('next ', '').slice(0, 3)));
  const ahead = (want - weekday(today) + 7) % 7 || 7;
  return addDays(today, next && ahead < 7 ? ahead + (want > weekday(today) || want === 0 ? 7 : 0) : ahead);
}
export function readTime(s: string): string {
  s = s.toLowerCase().replace(/^(at|by) /, '');
  if (s === 'noon') return '12:00';
  const m = /^(\d{1,2})(?::(\d\d))? ?([ap]m)?$/.exec(s)!;
  let h = +m[1];
  if (m[3]) { if (h < 1 || h > 12) return ''; h = (h % 12) + (m[3] === 'pm' ? 12 : 0); }
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}

/**
 * Reads "Send invoice tomorrow 3pm due fri #work !". Only words at the END count, so a title
 * like "Friday report" is left alone.
 */
export function parseQuick(text: string, today: string, lists: string[]): TaskPatch & { title: string } {
  let rest = text.trim();
  const out: TaskPatch = {};
  const take = (re: string, f: (m: RegExpExecArray) => boolean) => {
    const m = new RegExp(`^(.*?\\S)\\s+${re}$`, 'i').exec(rest);
    if (!m || !f(m)) return false;
    rest = m[1];
    return true;
  };
  const set = <K extends keyof TaskPatch>(k: K, v: TaskPatch[K]) => { if (out[k] !== undefined || v === '') return false; out[k] = v; return true; };
  for (let going = true; going;) {
    going =
      take('for (\\d{1,3}(?:\\.5)?) ?(h|hr|hrs|hours?|m|mins?|minutes?)', (m) => { const n = +m[2] * (m[3][0].toLowerCase() === 'h' ? 60 : 1); return n > 0 && n <= 1440 && Number.isInteger(n) && set('mins', n); }) ||
      take('!{1,3}', () => set('priority', 1)) ||
      take('#(\\S+)', (m) => { const i = lists.findIndex((l) => l && l.toLowerCase().startsWith(m[2].toLowerCase())); return i >= 0 && set('list', i); }) ||
      take('every ?(day|weekday|week|month|year)', (m) => set('repeat', ({ day: 'daily', weekday: 'weekdays', week: 'weekly', month: 'monthly', year: 'yearly' } as Record<string, Repeat>)[m[2].toLowerCase()])) ||
      take(`(?:due|by) (${DATE})(?: (${TIME}))?`, (m) => { const d = readDate(m[2], today); if (!set('due', d)) return false; if (m[3]) out.dueTime = readTime(m[3]); return true; }) ||
      take(`(?:from )?(${TIME}) ?(?:-|–|to|until) ?(${TIME})`, (m) => {
        const a = readTime(m[2]), b = readTime(m[3]);
        if (!a || !b || out.mins !== undefined || !set('time', a)) return false;
        out.mins = (+b.slice(0, 2) * 60 + +b.slice(3) - +a.slice(0, 2) * 60 - +a.slice(3) + 1440) % 1440;
        return true;
      }) ||
      take(`(${DATE})(?: (${TIME}))?`, (m) => { const d = readDate(m[2], today); if (!set('day', d)) return false; if (m[3]) set('time', readTime(m[3])); return true; }) ||
      take(`(${TIME})(?=$)`, (m) => set('time', readTime(m[2])));
  }
  if (out.time && !out.day) out.day = today;
  if (out.repeat && !out.day && !out.due) out.day = today;
  return { title: rest, ...out };
}
