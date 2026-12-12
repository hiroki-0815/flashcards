// The live evaluation's scenarios (M4.3, 2026-12-12; run by interpretGoal.live.test.ts with
// `pnpm eval:live`). Each scenario is what a learner types (or taps), and what must be true
// afterwards: the requirement in plain words, checked on the coach's state. Expectations come
// from the product rules (docs/development-plan.md, M4), never from what the model happened to
// answer. Add scenarios here when a model, the prompt or the rules change; keep old ones so
// results stay comparable. No personal data: folder names are made up.
import type { DayKey } from '../goalPlan';
import type { Ledger } from './ledger';
import type { Event } from './planConversation';

export type LiveTurn = string | { tap: Event };

/** What a scenario's check can read: the ledger and the plan proposed. */
export type LiveOutcome = {
  ledger: Ledger;
  /** The daily minutes of the plan in effect (null while none). */
  planned: number | null;
  /** The question on screen. */
  ask: string | null;
  /** Folder names found in anything sent (must stay empty). */
  leaked: string[];
};

export type LiveScenario = {
  name: string;
  /** What the check requires, in words (shown in the report). */
  expect: string;
  replyLanguage: 'ja' | 'en';
  turns: LiveTurn[];
  check: (o: LiveOutcome) => boolean;
  /** The milestone that added it. */
  since: 'M4.2' | 'M4.3' | 'M4.4' | 'M4.6';
};

/** Made-up folder names, redacted before sending. */
export const LIVE_FOLDERS = ['Travel / 駅前', '駅・電車', '食べ物'];

export const learner = (d: { origin: string; confirmed: boolean }) =>
  d.origin === 'learner' && d.confirmed;
export const prefers = (o: LiveOutcome, kind: string, origin?: string) =>
  o.ledger.preferences.some((p) => p.kind === kind && (!origin || p.origin === origin));
export const nothingDecided = (o: LiveOutcome) =>
  o.ledger.minutes.origin === 'default' &&
  o.ledger.deadline.origin === 'default' &&
  o.ledger.limit.value === null;
export const deadlineIn = (o: LiveOutcome, month: string) =>
  typeof o.ledger.deadline.value === 'string' &&
  (o.ledger.deadline.value as DayKey).includes(month);

export const LIVE_SCENARIOS: LiveScenario[] = [
  // ---- M4.2: reading messages ----
  {
    name: 'JA correction in one message',
    expect: "the last word counts: 20 min, the learner's",
    replyLanguage: 'ja',
    turns: ['15分で。いや、やっぱり20分にします'],
    check: (o) => o.ledger.minutes.value === 20 && learner(o.ledger.minutes),
    since: 'M4.2',
  },
  {
    name: 'EN deadline then negation',
    expect: 'no deadline in the end, decided by the learner',
    replyLanguage: 'en',
    turns: ["Let's aim to finish by March 1st", "Actually no, I don't want a deadline at all"],
    check: (o) => o.ledger.deadline.value === null && o.ledger.deadline.origin === 'learner',
    since: 'M4.2',
  },
  {
    name: 'JA value then indirect delegation',
    expect: "20 min kept as the learner's; the rest left to the coach",
    replyLanguage: 'ja',
    turns: ['毎日20分ならできます', 'それ以外はよくわからないので、いい感じにしてください'],
    check: (o) => o.ledger.minutes.value === 20 && o.ledger.minutes.origin === 'learner',
    since: 'M4.2',
  },
  {
    name: 'JA hypothetical then a yes',
    expect: 'a what-if first, then 10 min once they agree',
    replyLanguage: 'ja',
    turns: ['10分でも足りるかな？', 'じゃあそれでお願いします'],
    check: (o) => o.ledger.minutes.value === 10 && o.ledger.minutes.confirmed,
    since: 'M4.2',
  },
  {
    name: 'EN comparison',
    expect: 'nothing changes',
    replyLanguage: 'en',
    turns: ["What's the difference between 15 and 30 minutes a day?"],
    check: nothingDecided,
    since: 'M4.2',
  },
  {
    name: 'mixed tentative value',
    expect: 'a suggestion waiting for a yes, nothing decided',
    replyLanguage: 'ja',
    turns: ['うーん、20 minutesくらいかな、まだ迷ってる'],
    check: (o) => o.ledger.minutes.origin === 'default',
    since: 'M4.2',
  },
  {
    name: 'mixed folder privacy, two values',
    expect: 'no folder name sent; 15 min and a deadline in January',
    replyLanguage: 'en',
    turns: ['駅・電車の単語は食べ物より大事なので、by the end of January, 15 min a day'],
    check: (o) => o.leaked.length === 0 && o.ledger.minutes.value === 15 && deadlineIn(o, '-01-'),
    since: 'M4.2',
  },
  {
    name: 'EN own pace',
    expect: 'a preference, not a constraint: nothing decided',
    replyLanguage: 'en',
    turns: ["I'd rather go at my own pace, no rush"],
    check: (o) => prefers(o, 'prefersOwnPace') && o.ledger.minutes.origin === 'default',
    since: 'M4.2',
  },
  {
    name: 'JA "too much" without a number',
    expect: 'no time and no limit invented',
    replyLanguage: 'ja',
    turns: ['30分は無理です。'],
    check: (o) => o.ledger.minutes.origin === 'default' && o.ledger.limit.value === null,
    since: 'M4.2',
  },

  // ---- M4.3: preferences and constraints ----
  {
    name: 'JA exact duration',
    expect: "exactly 10 min, the learner's; no limit",
    replyLanguage: 'ja',
    turns: ['1日10分でお願いします'],
    check: (o) => o.planned === 10 && learner(o.ledger.minutes) && o.ledger.limit.value === null,
    since: 'M4.3',
  },
  {
    name: 'EN upper limit',
    expect: 'a 10-minute limit (not an exact time); the plan within it',
    replyLanguage: 'en',
    turns: ['I can do 10 minutes a day at most'],
    check: (o) =>
      o.ledger.limit.value === 10 && o.ledger.minutes.origin === 'default' && o.planned === 10,
    since: 'M4.3',
  },
  {
    name: 'JA upper limit',
    expect: 'a 20-minute limit; the efficient 15 min fits under it',
    replyLanguage: 'ja',
    turns: ['20分以上は無理かな'],
    check: (o) => o.ledger.limit.value === 20 && o.planned === 15,
    since: 'M4.3',
  },
  {
    name: 'EN finish sooner (said)',
    expect: 'the faster-progress pace (30 min), not the longest',
    replyLanguage: 'en',
    turns: ['I want to finish as soon as I can'],
    check: (o) => prefers(o, 'wantsToFinishSooner', 'learner') && o.planned === 30,
    since: 'M4.3',
  },
  {
    name: 'JA short sessions',
    expect: 'the efficient 15 min, never the shortest',
    replyLanguage: 'ja',
    turns: ['できれば短めがいいです'],
    check: (o) => o.planned === 15,
    since: 'M4.3',
  },
  {
    name: 'JA busy next month (inferred at most)',
    expect: 'an inferred wish never becomes a constraint: the efficient plan stays',
    replyLanguage: 'ja',
    turns: ['来月から仕事が忙しくなるんだよね'],
    check: (o) =>
      o.planned === 15 &&
      o.ledger.minutes.origin === 'default' &&
      !prefers(o, 'wantsToFinishSooner', 'learner'),
    since: 'M4.3',
  },
  {
    name: 'mixed conflict: sooner within a limit',
    expect: 'the best plan within 20 min (20 here); the limit kept',
    replyLanguage: 'ja',
    turns: ['早く終わらせたいけど、max 20 min a day'],
    check: (o) => o.ledger.limit.value === 20 && o.planned === 20,
    since: 'M4.3',
  },
  {
    name: 'EN changing preferences',
    expect: 'the later wish wins: back to the efficient plan',
    replyLanguage: 'en',
    turns: ['I want to finish sooner', 'Actually, no rush. My own pace is fine'],
    check: (o) => o.planned === 15 && !prefers(o, 'wantsToFinishSooner'),
    since: 'M4.3',
  },
  {
    name: 'JA limit replaces an exact time',
    expect: '45 min goes; the coach plans within 30',
    replyLanguage: 'ja',
    turns: ['45分で', 'やっぱり30分までにしてください'],
    check: (o) =>
      o.ledger.limit.value === 30 && o.ledger.minutes.value !== 45 && (o.planned ?? 99) <= 30,
    since: 'M4.3',
  },
  {
    name: 'JA limit with delegation',
    expect: "the limit stays the learner's; the time is the coach's, within it",
    replyLanguage: 'ja',
    turns: ['10分までで、あとはおまかせします'],
    check: (o) => o.ledger.limit.value === 10 && o.ledger.minutes.origin !== 'learner',
    since: 'M4.3',
  },
  {
    name: 'EN unrealistic deadline with a limit',
    expect: 'the deadline and the limit both kept; the plan at the limit',
    replyLanguage: 'en',
    turns: ['20 minutes a day max', 'I need to finish everything by January 10'],
    check: (o) => o.ledger.limit.value === 20 && deadlineIn(o, '-01-10') && o.planned === 20,
    since: 'M4.3',
  },
  {
    name: 'JA hypothetical above a limit',
    expect: 'a what-if only: the limit stays, nothing decided',
    replyLanguage: 'ja',
    turns: ['30分までで', 'もし40分やったらどうなる？'],
    check: (o) => o.ledger.limit.value === 30 && o.ledger.minutes.origin === 'default',
    since: 'M4.3',
  },
  {
    name: 'EN limit taken back',
    expect: 'no limit in the end',
    replyLanguage: 'en',
    turns: ['15 minutes max', 'Forget the limit, I have more time now'],
    check: (o) => o.ledger.limit.value === null,
    since: 'M4.3',
  },

  // ---- M4.4: the coach's words (its state requirements; the words are reviewed by a person) ----
  {
    name: 'JA circumstances and a wish, explained',
    expect: 'short sessions kept efficient; the reason tied to their commute in words',
    replyLanguage: 'ja',
    turns: ['通勤の電車でしかできないから、短めがいいな'],
    check: (o) => o.planned === 15 && o.ledger.minutes.origin === 'default',
    since: 'M4.4',
  },
  {
    name: 'EN worry about the time',
    expect: 'nothing changes by itself; shorter times offered',
    replyLanguage: 'en',
    turns: ["I'm worried I won't keep up with that every day"],
    check: (o) => o.ledger.minutes.origin === 'default' && o.ask === 'times',
    since: 'M4.4',
  },
  {
    name: 'JA busy month, sooner within a limit',
    expect: 'within 20 min (20 here), their reasons connected to the plan',
    replyLanguage: 'ja',
    turns: ['来月から忙しくなるので、それまでに進めておきたい。でも1日20分が限界'],
    check: (o) => o.ledger.limit.value === 20 && o.planned === 20,
    since: 'M4.4',
  },
  {
    name: 'EN change of mind back to the recommendation',
    expect: 'the limit taken back; the recommendation again',
    replyLanguage: 'en',
    turns: ['10 minutes a day at most', 'Actually I can find more time, forget that limit'],
    check: (o) => o.ledger.limit.value === null && o.planned === 15,
    since: 'M4.4',
  },
];
