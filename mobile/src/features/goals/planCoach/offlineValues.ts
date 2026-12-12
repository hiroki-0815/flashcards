// M4.2 (approved 2026-12-11): what the coach reads without the AI, offline only. A message is
// read here only when the whole of it is a simply formatted value: a daily time ("15", "15分",
// "15 min"), a date ("12/20", "12月20日", "2026-12-20") or reminder times ("7:30, 21:00").
// No words or phrases are interpreted: anything else needs a connection (the AI reads it).
import { addDays, fromDayKey, type DayKey } from '../goalPlan';
import { MAX_GOAL_DAYS } from '../feasibility';
import { MAX_REMINDER_TIMES } from '../reminders';

export type OfflineValues = { minutes?: number; deadline?: DayKey; reminders?: string[] };

/** What the coach's latest message waits for (a bare number is a daily time only when asked). */
export type Open = 'plan' | 'minutes' | 'deadline' | 'reminders' | 'whatIf';

const pad = (n: number) => String(n).padStart(2, '0');

/** A real day from today to a year ahead, or null. */
function dayIn(year: number, month: number, day: number, today: DayKey): DayKey | null {
  const key = `${year}-${pad(month)}-${pad(day)}`;
  const date = fromDayKey(key);
  if (!date || date.getMonth() + 1 !== month || date.getDate() !== day) return null;
  return key >= today && key <= addDays(today, MAX_GOAL_DAYS) ? key : null;
}

function readDate(text: string, today: DayKey): DayKey | null {
  const full = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/u.exec(text);
  if (full) return dayIn(Number(full[1]), Number(full[2]), Number(full[3]), today);
  const short = /^(\d{1,2})\/(\d{1,2})$/u.exec(text) ?? /^(\d{1,2})月(\d{1,2})日$/u.exec(text);
  if (!short) return null;
  // Month and day without a year: the next time it comes (this year, else next year).
  const year = Number(today.slice(0, 4));
  const [month, day] = [Number(short[1]), Number(short[2])];
  return dayIn(year, month, day, today) ?? dayIn(year + 1, month, day, today);
}

function readTimes(text: string): string[] | null {
  const parts = text.split(/\s*[,、]\s*/u);
  if (parts.length > MAX_REMINDER_TIMES) return null;
  const times: string[] = [];
  for (const part of parts) {
    const m = /^(\d{1,2}):(\d{2})$/u.exec(part);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    times.push(`${pad(Number(m[1]))}:${m[2]}`);
  }
  return [...new Set(times)].sort();
}

/** The value a simply formatted message gives, or null (read by the AI when online). */
export function readOffline(text: string, open: Open, today: DayKey): OfflineValues | null {
  const value = text
    .normalize('NFKC')
    .trim()
    .replace(/[。.!！\s]+$/u, '');
  const minutes = /^(\d{1,3})\s*(分間?|min|mins|minutes?)$/iu.exec(value);
  const bare = open === 'minutes' ? /^(\d{1,3})$/u.exec(value) : null;
  const amount = minutes ?? bare;
  if (amount) {
    const n = Number(amount[1]);
    return n >= 1 && n <= 240 ? { minutes: n } : null;
  }
  const day = readDate(value, today);
  if (day) return { deadline: day };
  if (open === 'reminders') {
    const times = readTimes(value);
    if (times) return { reminders: times };
  }
  return null;
}
