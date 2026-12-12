// M4.2 (approved 2026-12-11): typed messages as the AI understood them (moves), applied by the
// conversation. Multi-turn conversations in Japanese, English and both; the AI's answers are
// scripted (what interpret-goal v6 returns for each message), the plans made up. Checked for
// state, origins and what the coach does next, not wording. Requirements
// (docs/development-plan.md, M4):
// - only "set" changes the plan; corrections keep the last value, negations set the opposite;
// - hypothetical questions, comparisons and dissatisfaction change nothing (a number in a
//   message is not a change), and are answered: a preview, the daily times, other times;
// - a doubtful value waits for a yes; a waiting suggestion is confirmed, turned down, or
//   dropped by any other message (never applied later by surprise);
// - delegating what is still open keeps what the learner said; a slot is replaced only when
//   the learner delegates it by name;
// - several moves in one message: every change applied together, the plan worked out once;
// - an answer with nothing usable changes nothing.
import { addDays, type DayKey } from '../goalPlan';
import type { MemorizationPlan } from '../memorizationPlan';
import {
  converse,
  currentAsk,
  initialState,
  nextWork,
  outdated,
  type ConversationState,
  type Line,
  type PlanRequest,
  type PlanResult,
  type Understood,
} from './planConversation';
import { valuesOf } from './ledger';

const TODAY: DayKey = '2026-12-09';
const day = (n: number) => addDays(TODAY, n);

function plan(minutes: number, request: PlanRequest): MemorizationPlan {
  return {
    target: request.target,
    totalWords: 100,
    earliest: { likely: day(30), late: day(34) },
    recommendation: 'efficient',
    recommendedMinutes: 20,
    minutes,
    reached: { likely: day(80 - minutes), late: day(90 - minutes) },
    moreTimeHelps: true,
    typical: null,
    reviews: { goalDueToday: 0, otherAnswersToday: 0, otherShareToday: 0 },
    deadline: null,
  };
}

/** Works out every plan the conversation waits for; counts them. */
let worked: PlanRequest[] = [];
function settle(state: ConversationState): ConversationState {
  let next = state;
  for (let work = nextWork(next); work; work = nextWork(next)) {
    const { request } = work;
    if (work.kind === 'plan') worked.push(request);
    const result: PlanResult = {
      plan: plan(request.minutes ?? 20, request),
      confidence: 'personal',
    };
    next =
      work.kind === 'plan'
        ? converse(next, { type: 'planned', request, result })
        : converse(next, {
            type: 'explained',
            request,
            explanation: { limits: ['consolidation'], typical: null, reviewSooner: null },
          });
  }
  return next;
}

const begin = () => {
  worked = [];
  const s = converse(initialState(TODAY, 90), { type: 'start', cards: 120 });
  return settle(
    converse(s, {
      type: 'places',
      placeIds: ['f1'],
      selection: { name: '駅', words: 100, notStarted: 100 },
    }),
  );
};
/** The learner types `text`; the AI understood `moves`. */
const typed = (s: ConversationState, text: string, moves: Understood[], reply?: string) =>
  settle(converse(s, { type: 'understood', text, moves }, { reply: reply ?? null }));
const keys = (s: ConversationState): string[] => {
  const last = [...s.entries].reverse().find((e) => e.from === 'coach');
  return last?.from === 'coach' ? last.lines.map((l: Line) => l.key) : [];
};
const set = (
  slot: 'minutes' | 'deadline' | 'reminders',
  value: number | string | null | string[],
  certainty: 'firm' | 'hedged' = 'firm',
) => ({ kind: 'set', slot, value, certainty, origin: 'learner' }) as Understood;

describe('changing the plan', () => {
  test('JA: 「15分で。いや、やっぱり20分で」: the correction wins, one plan worked out', () => {
    let s = begin();
    worked = [];
    s = typed(s, '15分で。いや、やっぱり20分で', [set('minutes', 15), set('minutes', 20)]);
    expect(s.ledger.minutes).toMatchObject({ value: 20, origin: 'learner', confirmed: true });
    expect(worked.map((r) => r.minutes)).toEqual([20]);
    expect(currentAsk(s)?.kind).toBe('proposal');
  });

  test('EN: a time, then "you decide", then a time again: each replaces the last', () => {
    let s = begin();
    s = typed(s, "Let's do 30 minutes", [set('minutes', 30)]);
    expect(s.draft.minutes).toBe(30);
    s = typed(s, 'Actually, you decide', [{ kind: 'delegate', slots: ['minutes'] }]);
    expect(s.ledger.minutes).toMatchObject({ value: null, origin: 'delegated' });
    expect(keys(s)).toContain('ackRecommended');
    s = typed(s, 'OK make it 10', [set('minutes', 10)]);
    expect(s.ledger.minutes).toMatchObject({ value: 10, origin: 'learner' });
  });

  test('JA: a deadline, then 「いや、期限はなしで」: no deadline, as the learner said', () => {
    let s = begin();
    s = typed(s, '3月1日までに', [set('deadline', '2027-03-01')]);
    expect(s.draft.deadline).toBe('2027-03-01');
    s = typed(s, 'いや、期限はなしで', [set('deadline', null)]);
    expect(s.ledger.deadline).toMatchObject({ value: null, origin: 'learner', confirmed: true });
    expect(keys(s)).toContain('ackNoDeadline');
  });

  test('mixed: 「20分で、remind me at 7:30」: both values, in one change', () => {
    let s = begin();
    worked = [];
    s = typed(s, '20分で、remind me at 7:30', [set('minutes', 20), set('reminders', ['07:30'])]);
    expect(valuesOf(s.ledger)).toMatchObject({ minutes: 20, reminderTimes: ['07:30'] });
    expect(worked).toHaveLength(1);
  });

  test('a value the plan already has: said so, nothing worked out again', () => {
    let s = typed(begin(), '20分', [set('minutes', 20)]);
    worked = [];
    s = typed(s, 'yes, 20 min', [set('minutes', 20)]);
    expect(keys(s)).toContain('alreadySo');
    expect(worked).toHaveLength(0);
  });
});

describe('numbers that are not changes', () => {
  test('JA: 「10分で足りる？」 previews 10 min and asks; nothing changes until yes', () => {
    let s = begin();
    s = typed(s, '10分で足りる？', [{ kind: 'hypothetical', values: { minutes: 10 } }]);
    expect(s.draft.minutes).toBeNull();
    expect(currentAsk(s)?.kind).toBe('whatIf');
    expect(s.ledger.suggestions.minutes).toMatchObject({ value: 10 });
    // "Then let's do that": the suggestion becomes the learner's.
    s = typed(s, 'じゃあそれで', [{ kind: 'confirm' }]);
    expect(s.ledger.minutes).toMatchObject({ value: 10, origin: 'learner', confirmed: true });
    expect(s.ledger.suggestions).toEqual({});
  });

  test('EN: "What\'s the difference between 10 and 20 min?" lists the times; nothing changes', () => {
    let s = begin();
    s = typed(s, "What's the difference between 10 and 20 min?", [
      { kind: 'compare', values: [{ minutes: 10 }, { minutes: 20 }] },
    ]);
    expect(currentAsk(s)?.kind).toBe('times');
    expect(s.ledger.minutes.origin).toBe('default');
  });

  test('JA: 「ちょっと長いなあ」 (too much time): shorter times offered; nothing changes', () => {
    let s = typed(begin(), '30分', [set('minutes', 30)]);
    s = typed(s, 'ちょっと長いなあ', [{ kind: 'dissatisfied', about: 'time' }]);
    const ask = currentAsk(s);
    expect(ask?.kind).toBe('times');
    expect(ask?.kind === 'times' && ask.options.every((o) => o.minutes < 30)).toBe(true);
    expect(s.draft.minutes).toBe(30);
  });

  test('EN: "is 15 too little?" is a question, not 15 min', () => {
    let s = begin();
    s = typed(s, 'is 15 too little?', [{ kind: 'hypothetical', values: { minutes: 15 } }]);
    expect(s.draft.minutes).toBeNull();
    expect(s.ledger.minutes.origin).toBe('default');
  });
});

describe('suggestions wait, and never come back later', () => {
  test('mixed: 「20ぐらいかな、not sure」: previewed and asked, not applied', () => {
    let s = begin();
    s = typed(s, '20ぐらいかな、not sure', [set('minutes', 25, 'hedged')]);
    expect(s.draft.minutes).toBeNull();
    expect(currentAsk(s)?.kind).toBe('whatIf');
    expect(keys(s)).toContain('whatIfClarify');
  });

  test('a waiting suggestion is dropped by an unrelated message; a later yes accepts the plan, not it', () => {
    let s = begin();
    s = typed(s, '10分なら？', [{ kind: 'hypothetical', values: { minutes: 10 } }]);
    s = typed(s, '休んだらどうなる？', [{ kind: 'question', topic: 'missedDays' }]);
    expect(s.ledger.suggestions).toEqual({});
    s = typed(s, 'OK, sounds good', [{ kind: 'confirm' }]);
    expect(s.draft.minutes).toBeNull(); // not the 10 asked about earlier
    expect(s.ledger.minutes).toMatchObject({ origin: 'coach', confirmed: true });
    expect(currentAsk(s)?.kind).toBe('reminders');
  });

  test('a doubtful value the plan already has: "already so", nothing left waiting; a yes then accepts the plan', () => {
    let s = typed(begin(), '20分で', [set('minutes', 20)]);
    s = typed(s, '20ぐらいかな', [set('minutes', 20, 'hedged')]);
    expect(keys(s)).toContain('whatIfSame');
    expect(s.ledger.suggestions).toEqual({});
    s = typed(s, 'うん', [{ kind: 'confirm' }]);
    expect(currentAsk(s)?.kind).toBe('reminders');
  });

  test('EN: "no, keep it" turns a suggestion down', () => {
    let s = typed(begin(), 'what about 10?', [{ kind: 'hypothetical', values: { minutes: 10 } }]);
    s = typed(s, 'no, keep it', [{ kind: 'reject' }]);
    expect(keys(s)).toContain('whatIfKept');
    expect(s.ledger.suggestions).toEqual({});
    expect(s.draft.minutes).toBeNull();
  });

  test('a new value while a suggestion waits: the value, and the suggestion is gone', () => {
    let s = typed(begin(), '10分なら？', [{ kind: 'hypothetical', values: { minutes: 10 } }]);
    s = typed(s, 'やっぱり30分で', [set('minutes', 30)]);
    expect(s.draft.minutes).toBe(30);
    expect(s.ledger.suggestions).toEqual({});
  });
});

describe('delegation', () => {
  test('mixed: 「1日20分で」 then "the rest is up to you": the 20 min stays the learner\'s', () => {
    let s = typed(begin(), '1日20分で', [set('minutes', 20)]);
    s = typed(s, 'the rest is up to you', [{ kind: 'delegate', slots: 'open' }]);
    expect(s.ledger.minutes).toMatchObject({ value: 20, origin: 'learner' });
    expect(s.ledger.deadline).toMatchObject({ value: null, origin: 'delegated' });
    expect(s.ledger.reminders).toMatchObject({ value: [], origin: 'delegated' });
    // Nothing left to ask: accepting goes straight to the card, no reminder question.
    s = typed(s, 'いいね', [{ kind: 'confirm' }]);
    expect(currentAsk(s)?.kind).toBe('card');
  });

  test("JA: 「時間もおまかせで」 names the slot: the learner's time is replaced", () => {
    let s = typed(begin(), '1日20分で', [set('minutes', 20)]);
    s = typed(s, '時間もおまかせで', [{ kind: 'delegate', slots: ['minutes'] }]);
    expect(s.ledger.minutes).toMatchObject({ value: null, origin: 'delegated' });
  });
});

describe('preferences and other moves', () => {
  test("an inferred preference never replaces the learner's stated one", () => {
    let s = typed(begin(), '期限は決めたくない', [
      { kind: 'preference', preference: 'prefersOwnPace', origin: 'learner' },
    ]);
    s = typed(s, 'I have an exam in March, I think', [
      { kind: 'preference', preference: 'prefersDeadline', origin: 'inferred' },
    ]);
    expect(s.ledger.preferences.map((p) => p.kind)).toEqual(['prefersOwnPace']);
    expect(keys(s)).toEqual(['noted']);
  });

  test('a change and a question in one message: the change is applied (the plan answers)', () => {
    let s = begin();
    s = typed(s, 'Make it 15 min. When would I be done?', [
      set('minutes', 15),
      { kind: 'question', topic: 'finish' },
    ]);
    expect(s.draft.minutes).toBe(15);
    expect(currentAsk(s)?.kind).toBe('proposal');
  });

  test('EN: "nah" to the plan on screen: other daily times are offered', () => {
    const s = typed(begin(), 'nah', [{ kind: 'reject' }]);
    expect(currentAsk(s)?.kind).toBe('times');
  });

  test('JA: 「別の単語にしたい」: words are picked by tapping; the chosen words never change', () => {
    const before = begin();
    const s = typed(before, '別の単語にしたい', [{ kind: 'changeWords' }]);
    expect(keys(s)).toContain('notReadFolders');
    expect(s.ledger.places).toEqual(before.ledger.places);
    expect(s.draft.placeIds).toEqual(before.draft.placeIds);
  });

  test('an answer with nothing usable: not understood, nothing changes', () => {
    const before = begin();
    const s = typed(before, 'asdfgh', [{ kind: 'unclear' }]);
    expect(keys(s)).toEqual(['notUnderstood']);
    expect(s.ledger).toEqual(before.ledger);
  });

  test("the AI's reply opens the coach's answer", () => {
    const s = typed(
      begin(),
      'おまかせで',
      [{ kind: 'delegate', slots: ['minutes'] }],
      'わかりました。',
    );
    expect(keys(s)[0]).toBe('aiReply');
  });
});

describe('an AI answer for an older conversation', () => {
  test('is out of date once the learner did something meanwhile (a tap, another message)', () => {
    const sent = begin();
    expect(outdated(sent, converse(sent, { type: 'minutes', minutes: 10 }))).toBe(true);
    expect(outdated(sent, typed(sent, 'hi', [{ kind: 'chat' }]))).toBe(true);
  });
  test('is still current while plans are only being worked out', () => {
    const sent = typed(begin(), '30分', [set('minutes', 30)]);
    const pending = converse(sent, { type: 'changeTime' });
    const worked = settle(pending);
    expect(outdated(pending, worked)).toBe(false);
  });
});

// Found in the live smoke test (2026-12-12): what the coach does after a correct reading.
describe('after the live smoke test', () => {
  test('mentioning folders next to a change (read as changeWords too): the change, words untouched', () => {
    const before = begin();
    const s = typed(before, '[folder 3]の単語は大事なので、by the end of January, 15 min a day', [
      { kind: 'changeWords' },
      set('deadline', '2027-01-31'),
      set('minutes', 15),
    ]);
    expect(valuesOf(s.ledger)).toMatchObject({ minutes: 15, deadline: '2027-01-31' });
    expect(s.ledger.places).toEqual(before.ledger.places);
  });

  test('"the rest is up to you" with the plan on screen: acknowledged, and the plan stays to accept', () => {
    let s = typed(begin(), '毎日20分ならできます', [set('minutes', 20)]);
    s = typed(s, 'それ以外はいい感じにしてください', [{ kind: 'delegate', slots: 'open' }]);
    expect(keys(s)).toEqual(expect.arrayContaining(['ackDelegated', 'ackNoReminders']));
    expect(currentAsk(s)?.kind).toBe('proposal');
  });

  test('"you decide" when reminders are asked: no reminders, and the plan card', () => {
    let s = typed(begin(), 'OK', [{ kind: 'confirm' }]);
    expect(currentAsk(s)?.kind).toBe('reminders');
    s = typed(s, 'お任せします', [{ kind: 'delegate', slots: ['reminders'] }]);
    expect(s.ledger.reminders).toMatchObject({ value: [], origin: 'delegated' });
    expect(currentAsk(s)?.kind).toBe('card');
  });

  test("a change and a question in one message: both the change and the app's own answer", () => {
    const s = typed(begin(), 'Make it 25 minutes. And what happens if I skip a day?', [
      set('minutes', 25),
      { kind: 'question', topic: 'missedDays' },
    ]);
    expect(s.draft.minutes).toBe(25);
    const said = s.entries.flatMap((e) => (e.from === 'coach' ? e.lines.map((l) => l.key) : []));
    expect(said).toContain('topicMissedDays');
    expect(currentAsk(s)?.kind).toBe('proposal');
  });

  test('"you pick the time" when the plan already has the coach\'s time: acknowledged as left to the coach', () => {
    const s = typed(begin(), "Let's say 20 minutes... actually no, you pick the time", [
      { kind: 'delegate', slots: ['minutes'] },
    ]);
    expect(s.ledger.minutes).toMatchObject({ origin: 'delegated' });
    expect(keys(s)).toEqual(['ackDelegated']);
    expect(currentAsk(s)?.kind).toBe('proposal');
  });

  test('comparing two daily times: exactly those are worked out and listed (the current one apart)', () => {
    let s = typed(begin(), '20分', [set('minutes', 20)]);
    worked = [];
    s = typed(s, '10分と30分ってどう違う？', [
      { kind: 'compare', values: [{ minutes: 10 }, { minutes: 30 }] },
    ]);
    const ask = currentAsk(s);
    expect(ask?.kind === 'times' && ask.options.map((o) => o.minutes)).toEqual([10, 30]);
    expect(worked.map((r) => r.minutes).sort()).toEqual([10, 30]);
  });
});
