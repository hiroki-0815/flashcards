// Study Coach: reads simple typed answers on the phone, so they need no AI call: a date, a
// number of minutes, times, "none". Anything else returns null, and only then does the app ask
// the AI (C4). Folders are never read from text: they are picked with buttons. Japanese and
// English, full-width or half-width.
import { plainQuotes } from '@/lib/text';

import { addDays, fromDayKey, toDayKey, type DayKey } from '../goalPlan';
import { OWN_PACE, type CoachChange, type CoachSlot } from './coachState';

/** The questions that can be answered by typing (folders are tap-only). */
export type TypedSlot = Exclude<CoachSlot, 'places'>;

/** As in the goal form: at most a year ahead, at most 3 reminder times, minutes 1–240. */
const MAX_GOAL_DAYS = 365;
const MAX_TIMES = 3;
const MAX_MINUTES = 240;

// Not "none" or なし: for minutes they could mean "no time" (the AI reads those).
const NO_LIMIT_WORDS = ['no limit', 'unlimited', '制限なし', '指定なし', '無制限'];
/**
 * The "At my own pace" option typed as its label (offline). Other wordings are understood by
 * the AI, from the conversation, not by more phrases here.
 */
const OWN_PACE_WORDS = [
  'at my own pace',
  'my own pace',
  'own pace',
  'no deadline',
  '自分のペースで学習',
  '自分のペースで',
  '自分のペース',
  'マイペース',
  '期限なし',
];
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
  return plainQuotes(text)
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[.!?。！？]+$/u, '')
    .trim()
    .replace(/\s+/g, ' ');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A date as typed (12/20, 12月20日, 2026-12-20, today, 明日) within a year from today; else null. */
export const readDeadline = (text: string, today: DayKey) => parseDeadline(normalize(text), today);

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
export function parseAnswer(slot: TypedSlot, text: string, today: DayKey): CoachChange | null {
  const clean = normalize(text);
  if (!clean) return null;
  switch (slot) {
    case 'deadline': {
      if (OWN_PACE_WORDS.includes(clean)) return { deadline: OWN_PACE };
      const deadline = parseDeadline(clean, today);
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

// ---- Going back, starting over, asking for a recommendation (read on the phone, never sent to
// the AI) ------------------------------------------------------------------------------------

/** What a typed message asks the coach to do instead of answering. */
export type CoachCommand = 'back' | 'restart' | 'recommend';

const BACK_PHRASES = [
  'back',
  'go back',
  'previous',
  'previous question',
  'the previous question',
  'go to the previous question',
  'last question',
  'one step back',
  'step back',
  '戻る',
  '戻って',
  '戻りたい',
  '戻ります',
  'もどる',
  'もどって',
  '前に戻る',
  '前に戻って',
  '前の質問',
  '前の質問に戻る',
  '前の質問に戻って',
  'ひとつ前',
  '一つ前',
  'ひとつ前に戻る',
  'ひとつ前に戻って',
  '一つ前に戻る',
  '一つ前に戻って',
];
const RESTART_PHRASES = [
  'start over',
  'restart',
  'reset',
  'start again',
  'begin again',
  'start from the beginning',
  'from the beginning',
  'start from scratch',
  'start fresh',
  '最初から',
  '最初からやり直す',
  '最初からやり直し',
  '最初からやり直したい',
  'はじめから',
  'はじめからやり直す',
  '初めから',
  '初めからやり直す',
  'やり直し',
  'やり直',
  '最初からやり直',
  'はじめからやり直',
  '初めからやり直',
  'やりなおし',
  'やり直す',
  'やりなおす',
  'やり直したい',
  'もう一度最初から',
  'リセット',
  'リスタート',
];
const RECOMMEND_PHRASES = [
  "i don't know",
  'i dont know',
  "don't know",
  'dont know',
  'idk',
  'not sure',
  "i'm not sure",
  'im not sure',
  'no idea',
  'i have no idea',
  "i can't decide",
  'i cant decide',
  'you decide',
  'you choose',
  'you pick',
  'up to you',
  "it's up to you",
  'your call',
  'help me choose',
  'help me decide',
  'what do you recommend',
  'what would you recommend',
  'what do you suggest',
  'what would you suggest',
  'any recommendation',
  'any recommendations',
  'any suggestions',
  'recommend',
  'recommend one',
  'your recommendation',
  'わからない',
  '分からない',
  'わかりません',
  '分かりません',
  'わかんない',
  '分かんない',
  'よくわからない',
  'よく分からない',
  '決められない',
  '決めていない',
  '決めてない',
  'まだ決めてない',
  'まだ決めていない',
  '決まってない',
  '決まっていない',
  '未定',
  '迷う',
  '迷っている',
  '迷ってる',
  'おまかせ',
  'お任せ',
  'おまかせします',
  'お任せします',
  'まかせる',
  '任せる',
  '任せます',
  'おすすめ',
  'おすすめは',
  'おすすめはある',
  'おすすめはありますか',
  'お勧めは',
  'オススメは',
  'オススメ',
  'どれがいい',
  'どれがいいですか',
  'どうしたらいい',
  'どうすればいい',
];
/** Politeness around a phrase ("can we go back please", "戻ってください"), in either language. */
const LEADING =
  /^(please|can we|can i|could we|could i|let's|lets|let me|i want to|i'd like to|i would like to|wait|hmm|ok|okay|sorry|えっと|ちょっと|すみません|やっぱり)[,、\s]*/u;
const TRAILING =
  /[,、\s]*(please|thanks|ください|下さい|お願いします|おねがいします|もらえますか|くれる|して|です)$/u;

/**
 * "Go back", "start over" or "I don't know / what do you recommend?" when that is the whole
 * message (with politeness around it), in English or Japanese; else null. A sentence that only
 * contains such words ("back by Friday", "not sure about Friday") is an answer for the AI.
 */
export function parseCommand(text: string): CoachCommand | null {
  let clean = normalize(text);
  for (let i = 0; i < 3; i++) {
    const next = clean.replace(LEADING, '').replace(TRAILING, '').trim();
    if (next === clean) break;
    clean = next;
  }
  if (BACK_PHRASES.includes(clean)) return 'back';
  if (RESTART_PHRASES.includes(clean)) return 'restart';
  if (RECOMMEND_PHRASES.includes(clean)) return 'recommend';
  return null;
}
