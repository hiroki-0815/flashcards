// Study Coach C11 step 4: what a typed message is, read on the phone when it can be, so common
// messages need no AI call and work offline. A question is never an answer: a value in it
// ("Is 10 minutes enough?", "12/20だったら？") is only previewed, never applied without a tap.
// Anything not read here goes to the AI (interpret-goal v4), which classifies it the same way.
import { plainQuotes } from '@/lib/text';

import type { DayKey } from '../goalPlan';
import {
  normalize,
  parseAnswer,
  parseCommand,
  readDeadline,
  type CoachCommand,
  type TypedSlot,
} from './coachParse';
import type { CoachChange, CoachTopic } from './coachState';

export type LocalReading =
  | { command: CoachCommand }
  | { change: CoachChange }
  | { question: CoachTopic }
  | { whatIf: CoachChange };

const fold = (text: string) => plainQuotes(text).normalize('NFKC').toLowerCase().trim();

const QUESTION_START =
  /^(what|what's|whats|how|when|why|which|is|are|am|can|could|would|will|does|do|did|should|if)\b/u;
const QUESTION_END =
  /(か|かな|かね|かしら|の|だったら|なら|たら|ったら|とは|って何|ってなに|って|足りる|足りない|間に合う|間に合わない|どう|どうなる|教えて|知りたい)$/u;
/** A request phrased politely as a question ("can you make it 20 min?", 20分にしてくれる？) is an answer. */
const REQUEST =
  /^(can|could|would|will) you (please )?(make|change|set|put|switch|move)\b|(にして|にしてください|に変えて|に変更して|にしてくれる|にしてもらえる|にしてほしい|に変えてくれる)[?。.!！\s]*$/u;
const QUESTION_WORDS = [
  'what if',
  'how about',
  'どうなる',
  'なぜ',
  'なんで',
  'どうして',
  'どうやって',
];

/**
 * Whether the message asks something rather than says it: a question mark, a question word
 * at the start ("is", "what if"), or a Japanese question ending (か, だったら, 足りる…).
 */
export function isQuestion(text: string): boolean {
  const folded = fold(text);
  if (REQUEST.test(folded)) return false;
  if (/[?]\s*$/u.test(folded)) return true;
  if (QUESTION_START.test(folded)) return true;
  if (QUESTION_END.test(folded.replace(/[。.!！\s]+$/u, ''))) return true;
  return QUESTION_WORDS.some((word) => folded.includes(word));
}

/** Topic patterns, checked in order (the first that matches wins). */
const TOPICS: [CoachTopic, RegExp][] = [
  [
    'missedDays',
    /\b(miss(ed)? (a |one |some )?days?|skip(ped)? (a |one |some )?days?|days? off|can'?t study|cannot study|don'?t study)\b|休んだら|休む日|休んでしまったら|休みの日|サボ|さぼ|できない日|できなかった日|学習できない|勉強できない|やらなかったら|やらない日|しなかったら|抜けた/u,
  ],
  [
    'fsrs',
    /\b(fsrs|spaced repetition|forgetting curve|algorithm)\b|忘却曲線|間隔反復|アルゴリズム/u,
  ],
  ['forgotten', /\b(forget|forgot|forgotten)\b|忘れ|思い出せな|間違え|間違った/u],
  ['established', /\b(established|memori[sz]ed|mastered)\b|定着|覚えた|覚えられた|覚えたこと/u],
  [
    'fsrs',
    /\b(schedul(e|ed|es|ing)|intervals?|science|scientific|research)\b|how (do|does|are) (the )?reviews?|間隔|タイミング|スケジュール|科学|仕組み|研究|いつ復習|次の復習/u,
  ],
  [
    'finish',
    /\b(finish(ed)?|complet(e|ed|ion)|be done|how long will it take)\b|終わる|終わり|終わら|完了|いつまでに|いつ終|達成|ゴール/u,
  ],
  [
    'workload',
    /\b(how many|how much|how long|workload|reviews? a day|a day|per day|each day|busiest)\b|復習の量|どのくらい|どれくらい|何分|何語|負担|1日|一日|毎日|忙しい/u,
  ],
  [
    'adjust',
    /\b(change|adjust|edit|modify|pause|later)\b|変え|変更|調整|あとから|後から|一時停止|止め/u,
  ],
];

/** The planning topic a question is about, or null (unknown: the AI reads it). */
export function parseTopic(text: string): CoachTopic | null {
  const folded = fold(text);
  return TOPICS.find(([, pattern]) => pattern.test(folded))?.[0] ?? null;
}

const NO_LIMIT = /\b(no limit|unlimited)\b|無制限|制限なし/u;
const MINUTES = /(\d{1,3})\s*(分|mins?\b|minutes?\b)/u;
const HOURS = /(\d)\s*(時間|hours?\b|hrs?\b)/u;
const DATES = [
  /\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?/u,
  /\d{1,2}月\d{1,2}日?/u,
  /(?<![\d:/])\d{1,2}\/\d{1,2}(?![\d/])/u,
];

/**
 * The deadline and minutes a sentence mentions (a date like 12/20 or 12月20日, minutes or
 * hours, "no limit"), read on the phone. Words like "Friday" or 来月 are left to the AI.
 */
export function findValues(text: string, today: DayKey): CoachChange {
  const folded = normalize(text);
  const values: CoachChange = {};
  if (NO_LIMIT.test(folded)) values.minutes = null;
  else {
    const minutes = MINUTES.exec(folded);
    const hours = HOURS.exec(folded);
    const value = minutes ? Number(minutes[1]) : hours ? Number(hours[1]) * 60 : NaN;
    if (Number.isInteger(value) && value >= 1 && value <= 240) values.minutes = value;
  }
  for (const pattern of DATES) {
    const match = pattern.exec(folded);
    const deadline = match ? readDeadline(match[0], today) : null;
    if (deadline) {
      values.deadline = deadline;
      break;
    }
  }
  return values;
}

/** Words for a day or an amount of time that only the AI reads (a "1日" or "a day" is not one). */
const VALUE_WORDS =
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|next|week|weeks|month|months|january|february|march|april|may|june|july|august|september|october|november|december|half an hour|an hour|hours?|minutes?|mins?)\b|[月火水木金土日]曜|来週|再来週|来月|今月|月末|週末|年末|明日|あした|明後日|時間|分|半年/u;
const mentionsValue = (text: string) => {
  const folded = fold(text).replace(/(1|一)\s*日|\b(a|one|per|each) day\b/gu, '');
  return /\d/u.test(folded) || VALUE_WORDS.test(folded);
};

/**
 * What the phone can read: a command, a question (with values: a what-if; without: a known
 * topic), or a plain answer to the open question. null: the AI reads it (if it can be reached).
 */
export function readLocally(
  asking: TypedSlot | 'plan',
  text: string,
  today: DayKey,
): LocalReading | null {
  const command = parseCommand(text);
  if (command) return { command };
  if (isQuestion(text)) {
    const values = findValues(text, today);
    if (Object.keys(values).length > 0) return { whatIf: values };
    // A value the phone can't read ("next Friday", 来月末, "half an hour"): the AI reads it.
    if (mentionsValue(text)) return null;
    const topic = parseTopic(text);
    return topic ? { question: topic } : null;
  }
  if (asking === 'plan') return null;
  const change = parseAnswer(asking, text, today);
  return change ? { change } : null;
}
