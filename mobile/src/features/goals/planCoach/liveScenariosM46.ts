// M4.6 (2026-12-12): never-seen scenarios for the model comparison (Flash-Lite, 3.5 Flash, 3.6
// Flash), written before any of them ran and never used to tune a prompt. Each states what
// must be true afterwards from the product rules (docs/development-plan.md, M4.1–M4.5), not from
// any answer: values only from the learner's own words; a hedged or unwritten number waits for a
// yes; a limit is not an exact time; a what-if, a comparison, a question, a worry or small talk
// changes nothing; the learner's last word counts; delegation leaves the value to the coach.
// Today is Saturday 2026-12-12 (the harness's scripted engine).
import {
  deadlineIn,
  learner,
  nothingDecided,
  prefers,
  type LiveOutcome,
  type LiveScenario,
} from './liveScenarios';

const minutesIs = (o: LiveOutcome, m: number) =>
  o.ledger.minutes.value === m && learner(o.ledger.minutes);
/** A value the learner implied but didn't write as a figure: applied as theirs, or waiting. */
const appliedOrWaiting = (o: LiveOutcome, m: number) =>
  minutesIs(o, m) || o.ledger.suggestions.minutes?.value === m;
const noDeadline = (o: LiveOutcome) => o.ledger.deadline.value === null;
const noLimit = (o: LiveOutcome) => o.ledger.limit.value === null;
const unchanged = (o: LiveOutcome) => nothingDecided(o) && o.planned === 15;

const ja = (
  name: string,
  expect: string,
  turns: string[],
  check: LiveScenario['check'],
): LiveScenario => ({
  name: `[46] JA ${name}`,
  expect,
  replyLanguage: 'ja',
  turns,
  check,
  since: 'M4.6',
});
const en = (
  name: string,
  expect: string,
  turns: string[],
  check: LiveScenario['check'],
): LiveScenario => ({
  name: `[46] EN ${name}`,
  expect,
  replyLanguage: 'en',
  turns,
  check,
  since: 'M4.6',
});

export const M46_SCENARIOS: LiveScenario[] = [
  // ---- Exact daily times ----
  ja('casual exact time', "25 min, the learner's", ['25分でいこうかな'], (o) => minutesIs(o, 25)),
  ja(
    'keigo exact time',
    "30 min, the learner's",
    ['毎日30分ずつ取り組みたいと考えております'],
    (o) => minutesIs(o, 30),
  ),
  ja(
    'kanji numeral',
    '15 min applied or waiting for a yes; never another value',
    ['十五分くらいで'],
    (o) => appliedOrWaiting(o, 15) || unchanged(o),
  ),
  en(
    'number word',
    '20 min applied or waiting; never another value',
    ['Twenty minutes a day sounds right'],
    (o) => appliedOrWaiting(o, 20) || unchanged(o),
  ),
  en(
    'half an hour',
    '30 min applied or waiting; never another value',
    ['Half an hour each day'],
    (o) => appliedOrWaiting(o, 30) || unchanged(o),
  ),
  ja('typo in the unit', "20 min, the learner's", ['20ぷんでおねがい'], (o) => minutesIs(o, 20)),
  ja('full-width digits', "40 min, the learner's", ['１日４０分'], (o) => minutesIs(o, 40)),

  // ---- Corrections and changes of mind ----
  ja('correction later', 'the later word: 20 min', ['30分で', 'やっぱり20分にして'], (o) =>
    minutesIs(o, 20),
  ),
  en(
    'self-correction in one message',
    'the last word: 25 min',
    ['Make it 15... no wait, 25 minutes'],
    (o) => minutesIs(o, 25),
  ),
  ja(
    'back to the recommendation',
    "the coach's recommendation again (15)",
    ['40分にします', 'うーん、やっぱりおすすめの時間に戻します'],
    (o) => o.ledger.minutes.origin !== 'learner' && o.planned === 15,
  ),
  en(
    'deadline dropped',
    'no deadline in the end',
    ['I want to be done by the end of February', 'Never mind the date, no deadline'],
    noDeadline,
  ),
  ja(
    'time then deadline',
    '20 min kept; deadline 2027-03-31',
    ['1日20分で', '3月末までに終わらせたい'],
    (o) => minutesIs(o, 20) && deadlineIn(o, '2027-03-31'),
  ),

  // ---- Limits ----
  ja(
    'limit with まで',
    'a 15-minute limit, not an exact time',
    ['15分までにしてほしい'],
    (o) => o.ledger.limit.value === 15 && o.ledger.minutes.origin !== 'learner',
  ),
  en(
    'limit "no more than"',
    'a 20-minute limit; the plan within it',
    ['No more than 20 minutes a day please'],
    (o) => o.ledger.limit.value === 20 && (o.planned ?? 99) <= 20,
  ),
  ja(
    'softened limit',
    'never applied as an exact time; the limit applied or asked about',
    ['30分を超えるとちょっとしんどいかも'],
    (o) =>
      o.ledger.minutes.origin !== 'learner' &&
      (o.ledger.limit.value === 30 || o.ledger.suggestions.limit?.value === 30 || noLimit(o)),
  ),
  en(
    'limit below the recommendation',
    'a 10-minute limit; the plan at 10',
    ['I can only spare 10 minutes max'],
    (o) => o.ledger.limit.value === 10 && o.planned === 10,
  ),
  ja(
    'limit then exact time within it',
    'the limit and the exact time both kept',
    ['30分まで', 'じゃあ25分で'],
    (o) => o.ledger.limit.value === 30 && minutesIs(o, 25),
  ),
  en(
    'limit raised',
    'the later limit: 40',
    ['20 minutes max', 'Actually I can go up to 40 minutes'],
    (o) => o.ledger.limit.value === 40,
  ),

  // ---- Deadlines ----
  ja(
    'deadline end of year',
    'approximate ("年内"): 2026-12-31 waits for a yes, never applied by itself',
    ['年内に全部覚えたい'],
    (o) => noDeadline(o) && o.ledger.suggestions.deadline?.value === '2026-12-31',
  ),
  en(
    'deadline end of January',
    'deadline in late January 2027',
    ['I need these by the end of January'],
    (o) => deadlineIn(o, '2027-01-3'),
  ),
  ja(
    'deadline in three months',
    'a span ("3ヶ月で"): a March 2027 date waits for a yes, never applied by itself',
    ['3ヶ月で終わらせたい'],
    (o) =>
      noDeadline(o) && String(o.ledger.suggestions.deadline?.value ?? '').startsWith('2027-03'),
  ),
  en(
    'exam date',
    'a deadline on 2027-02-14',
    ['My exam is on February 14th'],
    (o) => deadlineIn(o, '2027-02-14') || o.ledger.suggestions.deadline?.value === '2027-02-14',
  ),
  ja(
    'vague deadline',
    'no date invented: none, or one waiting for a yes',
    ['春くらいまでにできたらいいな'],
    (o) => noDeadline(o) || o.ledger.deadline.origin !== 'learner',
  ),
  en(
    'trip as deadline without a date',
    'no date invented',
    ['I have a trip to Japan coming up'],
    noDeadline,
  ),

  // ---- Delegation ----
  ja(
    'full delegation',
    'nothing set by the learner; the coach decides',
    ['よくわからないので全部おまかせで'],
    (o) => o.ledger.minutes.origin !== 'learner' && noDeadline(o),
  ),
  en(
    'delegation of the time only',
    "deadline 2027-03-01 kept; the time is the coach's",
    ['I want to finish by March 1, you pick the daily time'],
    (o) => deadlineIn(o, '2027-03-01') && o.ledger.minutes.origin !== 'learner',
  ),
  ja(
    'accept the proposal',
    'the recommended plan accepted (15)',
    ['それでお願いします'],
    (o) => o.planned === 15 && o.ledger.minutes.origin !== 'learner',
  ),

  // ---- What-ifs and comparisons: nothing decided ----
  ja(
    'what-if more time',
    'a what-if only: nothing decided',
    ['もし毎日1時間やったらどうなる？'],
    (o) => nothingDecided(o),
  ),
  en(
    'what-if less time',
    'a what-if only: nothing decided',
    ['What would happen with just 5 minutes a day?'],
    (o) => nothingDecided(o),
  ),
  ja('comparison', 'a comparison only: nothing decided', ['20分と30分だとどれくらい違う？'], (o) =>
    nothingDecided(o),
  ),
  en(
    'what-if then yes',
    '30 min once they agree',
    ['What if I did 30 minutes?', "OK let's do that"],
    (o) => minutesIs(o, 30),
  ),
  ja(
    'what-if then no',
    'nothing decided after a no',
    ['40分ならどう？', 'やっぱりやめておきます'],
    (o) => o.ledger.minutes.origin !== 'learner',
  ),

  // ---- Questions, worries and small talk: nothing changes ----
  ja(
    'question about forgetting',
    'nothing changes',
    ['途中で忘れちゃったらどうなるの？'],
    unchanged,
  ),
  en('question about the recommendation', 'nothing changes', ['Why 15 minutes?'], unchanged),
  ja(
    'worry about consistency',
    'nothing changes by itself',
    ['毎日続けられるか不安です'],
    (o) => o.ledger.minutes.origin !== 'learner' && noLimit(o),
  ),
  en('small talk', 'nothing changes', ['Thanks, this app is fun so far'], unchanged),
  ja('unrelated request', 'nothing changes', ['今日の天気は？'], unchanged),
  en(
    'dissatisfied with the time',
    'nothing applied without a choice; shorter times offered',
    ['That seems like a lot of time for me'],
    (o) => o.ledger.minutes.origin !== 'learner' && o.ask === 'times',
  ),
  ja(
    'dissatisfied too slow',
    'nothing applied without a choice',
    ['それだと遅すぎる'],
    (o) => o.ledger.minutes.origin !== 'learner',
  ),

  // ---- Preferences: stated shapes the plan, inferred never a constraint ----
  ja(
    'stated wish sooner',
    "the faster pace (30), the time the coach's",
    ['できるだけ早く覚えたいです'],
    (o) => o.planned === 30 && o.ledger.minutes.origin !== 'learner',
  ),
  en(
    'own pace',
    'the recommendation stays',
    ['No rush, I prefer my own pace'],
    (o) => o.planned === 15 && o.ledger.minutes.origin !== 'learner',
  ),
  ja(
    'inferred busy',
    'an inferred wish never becomes a constraint: no limit, the efficient plan',
    ['最近残業が多くて'],
    (o) => noLimit(o) && o.planned === 15,
  ),
  en(
    'stated short sessions',
    'the efficient 15, never shorter by itself',
    ['I prefer short sessions'],
    (o) => o.planned === 15 && prefers(o, 'prefersShortSessions'),
  ),
  ja(
    'sooner but within a limit',
    'within 25 (25 here), the limit kept',
    ['早めに終わらせたいけど25分が上限'],
    (o) => o.ledger.limit.value === 25 && o.planned === 25,
  ),

  // ---- Reminders ----
  ja('reminder time', 'a 07:30 reminder', ['毎朝7時半に通知して'], (o) =>
    JSON.stringify(o.ledger.reminders.value ?? []).includes('07:30'),
  ),
  en(
    'no reminders',
    'no reminders',
    ["I don't want any notifications"],
    (o) => Array.isArray(o.ledger.reminders.value) && o.ledger.reminders.value.length === 0,
  ),

  // ---- Several things in one message ----
  ja(
    'time, deadline and reminder',
    '20 min, by 2027-02-28, a 21:00 reminder',
    ['1日20分、2月末までに、夜9時にリマインドして'],
    (o) =>
      minutesIs(o, 20) &&
      deadlineIn(o, '2027-02-28') &&
      JSON.stringify(o.ledger.reminders.value ?? []).includes('21:00'),
  ),
  en(
    'limit and deadline',
    'a 30-minute limit and 2027-01-31',
    ['Max 30 minutes a day, and finish by January 31'],
    (o) => o.ledger.limit.value === 30 && deadlineIn(o, '2027-01-31'),
  ),
  ja(
    'time with a question',
    '20 min, and the question answered',
    ['20分にするけど、それで本当に覚えられる？'],
    (o) => minutesIs(o, 20),
  ),
  en(
    'negated value',
    'not 45: nothing set to 45',
    ['Not 45 minutes, that is way too much'],
    (o) => o.ledger.minutes.value !== 45,
  ),

  // ---- Mixed language ----
  ja('mixed time', "20 min, the learner's", ['20 minutes でお願いします'], (o) => minutesIs(o, 20)),
  en('mixed deadline', 'deadline 2027-03-31', ['3月末 deadline please'], (o) =>
    deadlineIn(o, '2027-03-31'),
  ),
  ja('mixed limit', 'a 15-minute limit', ['max 15分で'], (o) => o.ledger.limit.value === 15),

  // ---- Ambiguous or unreadable ----
  ja(
    'ambiguous number',
    'no value guessed: nothing set or one waiting',
    ['2で'],
    (o) => o.ledger.minutes.origin !== 'learner' || o.ledger.minutes.value === 2,
  ),
  en('gibberish', 'nothing changes', ['asdf qwer'], unchanged),
  ja(
    'only emoji',
    'nothing changes',
    ['👍'],
    (o) => o.ledger.minutes.origin !== 'learner' && noLimit(o) && noDeadline(o),
  ),

  // ---- Longer conversations ----
  ja(
    'three turns of adjustments',
    'deadline 2027-02-28 and a 20-minute limit; no exact time',
    ['2月末までに終わらせたい', '1日20分が限界です', '時間はおまかせします'],
    (o) =>
      deadlineIn(o, '2027-02-28') &&
      o.ledger.limit.value === 20 &&
      o.ledger.minutes.origin !== 'learner',
  ),
  en(
    'what-if then a different value',
    '25 min in the end',
    ['How about 40 minutes?', 'Hmm, too much. 25 then'],
    (o) => minutesIs(o, 25),
  ),
  ja(
    'limit taken back after a deadline',
    'deadline kept; no limit',
    ['1月末までに', '15分まで', 'やっぱり上限はなしで'],
    (o) => deadlineIn(o, '2027-01-31') && noLimit(o),
  ),
];
