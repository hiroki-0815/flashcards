// Study Coach (C1): reads simple typed answers on the phone, so they need no AI call: a folder
// name, a date, a number of minutes, times, "none". Anything else returns null, and only then
// does the app ask the AI (C4). Japanese and English, full-width or half-width.
import { addDays, fromDayKey, toDayKey, type DayKey } from '../goalPlan';
import { LIBRARY_PLACE, type GoalPlaceInput } from './coachPlaces';
import type { CoachChange, CoachSlot } from './coachState';

/** As in the goal form: at most a year ahead, at most 3 reminder times, minutes 1–240. */
const MAX_GOAL_DAYS = 365;
const MAX_TIMES = 3;
const MAX_MINUTES = 240;

const ALL_WORDS = [
  'all',
  'all cards',
  'everything',
  '全部',
  'ぜんぶ',
  'すべて',
  '全て',
  '全部のカード',
  'すべてのカード',
];
// Not "none" or なし: for minutes they could mean "no time" (the AI reads those).
const NO_LIMIT_WORDS = ['no limit', 'unlimited', '制限なし', '指定なし', '無制限'];
const NO_REMINDER_WORDS = [
  'no',
  'none',
  'no thanks',
  'no reminders',
  'nope',
  'skip',
  'なし',
  'いらない',
  '不要',
  'いりません',
  '結構です',
  'スキップ',
];
const TODAY_WORDS = ['today', '今日', 'きょう'];
const TOMORROW_WORDS = ['tomorrow', '明日', 'あした'];

/** Same text for comparing: NFKC (full-width → half-width), lower case, trimmed, no end punctuation. */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[.!?。！？]+$/u, '')
    .trim()
    .replace(/\s+/g, ' ');
}

const pad = (n: number) => String(n).padStart(2, '0');
const parts = (text: string) => text.split(/\s*[,、]\s*|\s+and\s+/u).filter(Boolean);

function parsePlaces(text: string, places: readonly GoalPlaceInput[]): string[] | null {
  if (ALL_WORDS.includes(text)) return [LIBRARY_PLACE];
  const ids: string[] = [];
  for (const part of parts(text)) {
    // The full name ("travel / 駅"), or the folder's own name if only one folder has it.
    const full = places.filter((p) => normalize(p.name) === part);
    const own = places.filter((p) => normalize(p.name.split(' / ').at(-1) ?? '') === part);
    const match = full.length === 1 ? full[0] : own.length === 1 ? own[0] : null;
    if (!match) return null;
    ids.push(match.id);
  }
  if (ids.length === 0) return null;
  if (ids.includes(LIBRARY_PLACE)) return [LIBRARY_PLACE];
  // Each once, in the list's order.
  return places.map((p) => p.id).filter((id) => ids.includes(id));
}

function parseDeadline(text: string, today: DayKey): DayKey | null {
  let day: DayKey | null = null;
  if (TODAY_WORDS.includes(text)) day = today;
  else if (TOMORROW_WORDS.includes(text)) day = addDays(today, 1);
  else {
    const full = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?$/u.exec(text);
    const short = /^(\d{1,2})[/月](\d{1,2})日?$/u.exec(text);
    if (full) day = `${full[1]}-${pad(+full[2])}-${pad(+full[3])}`;
    else if (short) {
      // This year's date, or next year's if it has passed.
      const year = Number(today.slice(0, 4));
      const thisYear = `${year}-${pad(+short[1])}-${pad(+short[2])}`;
      day = thisYear >= today ? thisYear : `${year + 1}-${pad(+short[1])}-${pad(+short[2])}`;
    }
  }
  if (!day || !fromDayKey(day) || toDayKey(fromDayKey(day)!) !== day) return null; // not a real date
  if (day < today || day > addDays(today, MAX_GOAL_DAYS)) return null;
  return day;
}

/** undefined = not understood; null = no limit. */
function parseMinutes(text: string): number | null | undefined {
  if (NO_LIMIT_WORDS.includes(text)) return null;
  const minutes = /^(\d{1,3})\s*(分|min|mins|minute|minutes|m)?(\s*a day|\s*per day)?$/u.exec(text);
  const hours = /^(\d)\s*(時間|h|hr|hour|hours)$/u.exec(text);
  const value = minutes ? Number(minutes[1]) : hours ? Number(hours[1]) * 60 : NaN;
  return Number.isInteger(value) && value >= 1 && value <= MAX_MINUTES ? value : undefined;
}

function parseTime(token: string): string | null {
  const clock = /^(\d{1,2}):(\d{2})$/u.exec(token);
  const japanese = /^(\d{1,2})時(半|(\d{1,2})分)?$/u.exec(token);
  let hours: number;
  let minutes: number;
  if (clock) [hours, minutes] = [Number(clock[1]), Number(clock[2])];
  else if (japanese)
    [hours, minutes] = [Number(japanese[1]), japanese[2] === '半' ? 30 : Number(japanese[3] ?? 0)];
  else return null;
  return hours <= 23 && minutes <= 59 ? `${pad(hours)}:${pad(minutes)}` : null;
}

function parseReminders(text: string): string[] | null {
  if (NO_REMINDER_WORDS.includes(text)) return [];
  const tokens = text.split(/\s*[,、]\s*|\s+and\s+|\s*と\s*|\s+/u).filter(Boolean);
  const times = tokens.map(parseTime);
  if (times.length === 0 || times.some((t) => t === null)) return null;
  const unique = [...new Set(times as string[])].sort();
  return unique.length <= MAX_TIMES ? unique : null;
}

/** The answer to the question about `slot`, if the text is simple enough; else null. */
export function parseAnswer(
  slot: CoachSlot,
  text: string,
  context: { places: readonly GoalPlaceInput[]; today: DayKey },
): CoachChange | null {
  const clean = normalize(text);
  if (!clean) return null;
  switch (slot) {
    case 'places': {
      const placeIds = parsePlaces(clean, context.places);
      return placeIds ? { placeIds } : null;
    }
    case 'deadline': {
      const deadline = parseDeadline(clean, context.today);
      return deadline ? { deadline } : null;
    }
    case 'minutes': {
      const minutes = parseMinutes(clean);
      return minutes === undefined ? null : { minutes };
    }
    case 'reminders': {
      const reminderTimes = parseReminders(clean);
      return reminderTimes ? { reminderTimes } : null;
    }
  }
}
