// Study Coach, words first (P4): the conversation's rules, with made-up plans whose numbers are
// known. Requirements (approved 2026-12-09):
// - default flow: pick the words → the recommended daily time and when they're likely
//   memorized → accept or adjust the time → (reminders) → confirm; no deadline question unless
//   the learner asks for one;
// - less time keeps the words and moves the date; finishing sooner suggests more time only
//   when that meaningfully helps, otherwise says why;
// - the kind of recommendation stays internal: efficient, a routine and a usual learner's plan
//   are worded differently, never as a judgement of the learner;
// - every displayed estimate comes from the plan worked out for exactly that request; nothing
//   is shown while it is being worked out; meaningful inputs are acknowledged at once;
// - no repeated notes; no unnecessary questions.
import { i18n } from '@/lib/i18n';

import { addDays, type DayKey } from '../goalPlan';
import type { DeadlineCheck } from '../deadline';
import type { MemorizationPlan, PlanExplanation } from '../memorizationPlan';
import {
  converse,
  currentAsk,
  goalToSave,
  initialState,
  meaningfullySooner,
  nextWork,
  type Ask,
  type ConversationState,
  type Event,
  type Line,
  type PlanRequest,
  type PlanResult,
} from './planConversation';
import { valuesOf } from './ledger';
import { lineText } from './planText';

const TODAY: DayKey = '2026-12-09';
const day = (n: number) => addDays(TODAY, n);
const SELECTION = { name: '駅', words: 100, notStarted: 100 };

function plan(over: Partial<MemorizationPlan> = {}): MemorizationPlan {
  return {
    target: 0.9,
    totalWords: 100,
    earliest: { likely: day(30), late: day(34) },
    recommendation: 'efficient',
    recommendedMinutes: 20,
    minutes: 20,
    reached: { likely: day(40), late: day(46) },
    moreTimeHelps: false,
    typical: null,
    reviews: { goalDueToday: 0, otherAnswersToday: 0, otherShareToday: 0 },
    deadline: null,
    ...over,
  };
}

/**
 * An engine for the tests: the plan for a request, from `byMinutes` (the daily time asked for,
 * or the recommendation when none was) and, with a deadline, `check`.
 */
function engine(
  byMinutes: Record<number, Partial<MemorizationPlan>>,
  options: {
    recommended?: number;
    confidence?: 'personal' | 'provisional';
    check?: (minutes: number, deadline: DayKey) => DeadlineCheck & { beforeEarliest: boolean };
    explanation?: PlanExplanation;
  } = {},
) {
  const recommended = options.recommended ?? 20;
  const planFor = (request: PlanRequest): PlanResult => {
    const minutes = request.minutes ?? recommended;
    const p = plan({
      recommendedMinutes: recommended,
      ...byMinutes[minutes],
      minutes,
      target: request.target,
      deadline: request.deadline && options.check ? options.check(minutes, request.deadline) : null,
    });
    return { plan: p, confidence: options.confidence ?? 'personal' };
  };
  /** Works out everything the conversation waits for, as the app would (one at a time). */
  const settle = (state: ConversationState): ConversationState => {
    let next = state;
    for (let work = nextWork(next); work; work = nextWork(next)) {
      next =
        work.kind === 'plan'
          ? converse(next, {
              type: 'planned',
              request: work.request,
              result: planFor(work.request),
            })
          : converse(next, {
              type: 'explained',
              request: work.request,
              explanation: options.explanation ?? {
                limits: ['consolidation'],
                typical: null,
                reviewSooner: null,
              },
            });
    }
    return record(next);
  };
  return { planFor, settle };
}

/** Every line the coach said in these tests (checked to render in both languages, last). */
const seen = new Map<string, Line>();
const record = (state: ConversationState) => {
  for (const e of state.entries) {
    if (e.from === 'coach')
      for (const l of e.lines) if (l.key !== 'aiReply') seen.set(JSON.stringify(l), l);
  }
  return state;
};

/**
 * The 90% path (before P4b): a plan without all-word details. New goals aim at every word (see
 * "all words" below); this path stays until P6 removes it, and keeps its tests until then.
 */
const start = () => converse(initialState(TODAY, 90, 0.9), { type: 'start', cards: 120 });
const pick = (state: ConversationState) =>
  converse(state, { type: 'places', placeIds: ['f1'], selection: SELECTION });

const t = i18n.getFixedT('en');
const formatDay = (d: DayKey) => d;
/** The coach's latest message, as the learner reads it. */
function lastSaid(state: ConversationState): string[] {
  record(state);
  const entry = [...state.entries].reverse().find((e) => e.from === 'coach');
  return entry && entry.from === 'coach' ? entry.lines.map((l) => lineText(l, t, formatDay)) : [];
}
const keysOf = (state: ConversationState): string[] =>
  state.entries.flatMap((e) => (e.from === 'coach' ? e.lines.map((l: Line) => l.key) : []));
const proposalKinds = (ask: Ask | null) =>
  ask?.kind === 'proposal' ? ask.options.map((o) => o.kind) : null;
const run = (
  state: ConversationState,
  events: Event[],
  settle: (s: ConversationState) => ConversationState,
) => events.reduce((s, e) => settle(converse(s, e)), state);

describe('the default flow', () => {
  test('the coach asks for the words first, and nothing else', () => {
    const s = start();
    expect(currentAsk(s)).toEqual({ kind: 'places' });
    expect(lastSaid(s)).toEqual([
      "Hi! Which words would you like to memorize? Pick one or more folders, and we'll find a pace that suits you.",
    ]);
  });

  test('picking the words is acknowledged at once, and nothing about the plan is shown until it is worked out', () => {
    const s = pick(start());
    expect(lastSaid(s)).toEqual(['駅: 100 words, all new to you.']);
    expect(currentAsk(s)).toBeNull();
    expect(s.pending?.working.key).toBe('workingPlan');
    // The recommendation is asked for (no daily time given, no deadline).
    expect(nextWork(s)).toEqual({
      kind: 'plan',
      request: { placeIds: ['f1'], minutes: null, deadline: null, target: 0.9 },
    });
  });

  test('the plan: the recommended time and when the words are likely memorized, from the plan itself', () => {
    const { settle } = engine({ 20: {} });
    const s = settle(pick(start()));
    // One message: the words acknowledged, then the plan (every word included; 90% memorized).
    expect(lastSaid(s)).toEqual([
      '駅: 100 words, all new to you.',
      'All 100 words are in your plan. About 20 min a day is enough to memorize 90% of them (90 words).',
      `That's likely around ${day(40)}, and around ${day(46)} at the latest.`,
      "Studying longer each day wouldn't make it much sooner, so there's no need to push yourself.",
    ]);
    expect(s.entries.filter((e) => e.from === 'coach')).toHaveLength(2); // greeting, then this
    // Accept, less time, a deadline (only if asked for): no sooner when more time doesn't help.
    expect(proposalKinds(currentAsk(s))).toEqual(['accept', 'lessTime', 'deadline']);
  });

  test('accepting asks only for reminders, then shows the plan card; the saved goal is the plan', () => {
    const { settle } = engine({ 20: {} });
    let s = run(settle(pick(start())), [{ type: 'accept' }], settle);
    expect(currentAsk(s)).toEqual({ kind: 'reminders' });
    s = converse(s, { type: 'reminders', times: [] });
    expect(currentAsk(s)).toEqual({ kind: 'card' });
    expect(goalToSave(s)).toEqual({
      placeIds: ['f1'],
      minutes: 20,
      target: 0.9,
      reminderTimes: [],
      deadline: null,
    });
    expect(keysOf(s)).not.toContain('askDeadline');
  });

  test('a result for an earlier request is never shown for a later one', () => {
    const { planFor } = engine({ 20: {}, 10: { reached: { likely: day(60), late: day(70) } } });
    let s = pick(start());
    const first = nextWork(s)!.request;
    s = converse(s, { type: 'planned', request: first, result: planFor(first) });
    s = converse(s, { type: 'lessTime' });
    // The time choices wait for their own plans; the plan of another request doesn't settle them.
    const stale = { ...first, minutes: 45 };
    s = converse(s, { type: 'planned', request: stale, result: planFor(stale) });
    expect(currentAsk(s)).toBeNull();
    expect(s.pending).not.toBeNull();
  });
});

describe('less time: the same words, a later date', () => {
  const plans = {
    20: {},
    15: { reached: { likely: day(46), late: day(52) }, moreTimeHelps: true },
    10: { reached: { likely: day(60), late: day(70) }, moreTimeHelps: true },
    5: { reached: null, moreTimeHelps: true },
  };

  test('each shorter time is offered with its own date (nearest first); none is shown before all are known', () => {
    const { settle } = engine(plans);
    let s = settle(pick(start()));
    s = converse(s, { type: 'lessTime' });
    expect(currentAsk(s)).toBeNull();
    expect(nextWork(s)?.request.minutes).toBe(15);
    s = settle(s);
    expect(currentAsk(s)).toEqual({
      kind: 'times',
      current: 20,
      options: [
        { minutes: 15, reached: { likely: day(46), late: day(52) } },
        { minutes: 10, reached: { likely: day(60), late: day(70) } },
        { minutes: 5, reached: null },
      ],
    });
  });

  test('picking one keeps every word and says how far the date moves', () => {
    const { settle } = engine(plans);
    const s = run(
      settle(pick(start())),
      [{ type: 'lessTime' }, { type: 'minutes', minutes: 10 }],
      settle,
    );
    expect(s.draft).toMatchObject({ placeIds: ['f1'], minutes: 10 });
    // The learner's pick, then one message: acknowledged (all words kept), then the new date.
    const said = s.entries.slice(-2);
    expect(
      said.map((e) => (e.from === 'coach' ? e.lines.map((l) => lineText(l, t, formatDay)) : null)),
    ).toEqual([
      null,
      [
        'Sure, 10 min a day.',
        `That's likely around ${day(60)}, and around ${day(70)} at the latest.`,
        "That's about 20 days later.",
      ],
    ]);
    // With a time of their own, the recommendation stays one tap away.
    expect(proposalKinds(currentAsk(s))).toEqual([
      'accept',
      'recommended',
      'lessTime',
      'sooner',
      'deadline',
    ]);
    expect(goalToSave(s)?.minutes).toBe(10);
  });

  test('a time that gets nowhere within a year says so (no date invented)', () => {
    const { settle } = engine(plans);
    const s = run(settle(pick(start())), [{ type: 'minutes', minutes: 5 }], settle);
    expect(lastSaid(s)).toEqual([
      'Sure, 5 min a day.',
      "With 5 min a day, 90% of your 100 words wouldn't be memorized within a year.",
    ]);
  });

  test('the shortest time offers no less time', () => {
    const { settle } = engine({ 5: {} }, { recommended: 5 });
    const s = settle(pick(start()));
    expect(proposalKinds(currentAsk(s))).toEqual(['accept', 'deadline']);
  });
});

describe('finishing sooner', () => {
  test('more time is suggested only when it meaningfully helps, and only the times that do', () => {
    // 20 min chosen; 30 is barely sooner, 45 and 60 clearly sooner.
    const { settle } = engine(
      {
        30: { recommendedMinutes: 30, reached: { likely: day(39), late: day(44) } },
        20: { moreTimeHelps: true, reached: { likely: day(40), late: day(46) } },
        45: { reached: { likely: day(30), late: day(33) } },
        60: { reached: { likely: day(29), late: day(32) } },
      },
      { recommended: 30 },
    );
    let s = run(settle(pick(start())), [{ type: 'minutes', minutes: 20 }], settle);
    expect(proposalKinds(currentAsk(s))).toContain('sooner');
    s = settle(converse(s, { type: 'sooner' }));
    const ask = currentAsk(s);
    expect(ask?.kind === 'times' && ask.options.map((o) => o.minutes)).toEqual([45, 60]);
  });

  test("when more time doesn't help, the coach says why instead of suggesting it", () => {
    const { settle } = engine(
      { 20: {} },
      {
        explanation: {
          limits: ['consolidation'],
          typical: null,
          reviewSooner: null,
        },
      },
    );
    const s = run(settle(pick(start())), [{ type: 'sooner', text: 'faster please' }], settle);
    expect(lastSaid(s)).toEqual([
      "Studying longer each day wouldn't make it much sooner, so there's no need to push yourself.",
      "Memories need days between reviews to settle, and that can't be rushed.",
    ]);
    expect(currentAsk(s)?.kind).toBe('proposal');
    expect(s.draft.minutes).toBeNull();
  });

  test('desired recall (95% in Settings) is offered as itself, not as memorizing 95% of the words', () => {
    const { settle } = engine(
      { 20: {} },
      {
        explanation: {
          limits: ['recall'],
          typical: null,
          reviewSooner: { minutes: 20, reached: { likely: day(32), late: day(36) } },
        },
      },
    );
    const s = run(settle(pick(start())), [{ type: 'sooner' }], settle);
    const said = lastSaid(s).join(' ');
    expect(said).toContain('memory target at 95% in Settings');
    expect(said).toContain('not how many words you learn');
    expect(said).toContain(day(32));
  });

  test('meaningfully sooner: at least a day, and a share of the time it takes', () => {
    // 40 days away: 15% is 6 days.
    expect(
      meaningfullySooner(TODAY, { likely: day(35), late: null }, { likely: day(40), late: null }),
    ).toBe(false);
    expect(
      meaningfullySooner(TODAY, { likely: day(34), late: null }, { likely: day(40), late: null }),
    ).toBe(true);
    // Any date beats none; none beats nothing.
    expect(meaningfullySooner(TODAY, { likely: day(300), late: null }, null)).toBe(true);
    expect(meaningfullySooner(TODAY, null, null)).toBe(false);
  });
});

describe('recommendations the engine is unsure of, in plain words', () => {
  test('a routine: no date and no "enough"; a steady time, reassessed as the learner reviews', () => {
    const { settle } = engine(
      { 30: { recommendation: 'routine', reached: null, earliest: null, moreTimeHelps: false } },
      { recommended: 30 },
    );
    const s = settle(pick(start()));
    expect(lastSaid(s)).toEqual([
      '駅: 100 words, all new to you.',
      "All 100 words are in your plan. From your reviews so far, I can't give a date yet for memorizing 90% of them (90 words): none of the daily times I plan with (up to an hour) gets there within a year.",
      "So for now I'd keep a steady 30 min a day: about what each day's reviews and new words take.",
      "As your reviews show how your memory develops, I'll keep updating the plan.",
    ]);
    expect(proposalKinds(currentAsk(s))).toEqual(['accept', 'lessTime', 'deadline']);
  });

  test("a short record: no date of the learner's own; a usual learner's plan, said as such", () => {
    const { settle } = engine(
      {
        20: {
          recommendation: 'usualLearner',
          reached: null,
          earliest: null,
          typical: { minutes: 20, reached: { likely: day(41), late: day(45) } },
        },
      },
      { confidence: 'provisional' },
    );
    const s = settle(pick(start()));
    // The typical learner's date is labelled a provisional guide, never the learner's own.
    expect(lastSaid(s)).toEqual([
      '駅: 100 words, all new to you.',
      "All 100 words are in your plan. You've only just started reviewing, so I can't estimate your own pace yet.",
      `As a provisional guide: a learner with typical memory would memorize 90% of them (90 words) around ${day(41)} with about 20 min a day. I'd start there.`,
      "Once you've reviewed for a while, I'll replace this guide with your own estimate.",
    ]);
  });

  test('a first estimate is said once, not with every change', () => {
    const { settle } = engine(
      { 20: {}, 15: { reached: { likely: day(45), late: day(50) } } },
      { confidence: 'provisional' },
    );
    let s = settle(pick(start()));
    expect(lastSaid(s)).toContain("It's a first estimate, and it will get sharper as you review.");
    s = run(s, [{ type: 'minutes', minutes: 15 }], settle);
    expect(keysOf(s).filter((k) => k === 'provisional')).toHaveLength(1);
  });

  test('nothing the coach can say describes the learner as weak', () => {
    for (const lang of ['en', 'ja'] as const) {
      const all = JSON.stringify(i18n.getResourceBundle(lang, 'translation').planCoach);
      expect(all).not.toMatch(/weak|poor|bad memory|苦手|弱い|悪い/i);
    }
  });
});

describe('a deadline, only when asked for', () => {
  const unlikely = (minutes: number, deadline: DayKey) => ({
    estimable: true as const,
    deadline,
    target: 0.9 as const,
    newWords: { kind: 'by' as const, lastNewDay: addDays(deadline, -6) },
    forecast: null as never,
    chance: minutes >= 45 ? 0.85 : 0.3,
    reachedChance: 0.4,
    likelihood: minutes >= 45 ? ('likely' as const) : ('unlikely' as const),
    reason: minutes >= 45 ? null : ('time' as const),
    realistic: { coverage: 0.7, words: minutes >= 45 ? 92 : 70 },
    firstLearning: null,
    alternatives:
      minutes >= 45
        ? []
        : [
            { kind: 'moreMinutes' as const, minutesPerDay: 45, chance: 0.85 },
            { kind: 'laterDay' as const, day: day(50), chance: 0.82 },
          ],
    beforeEarliest: false,
  });

  test('an unlikely day: said honestly with what would work, each one tap away', () => {
    const { settle } = engine({ 20: {}, 45: {} }, { check: unlikely });
    let s = run(settle(pick(start())), [{ type: 'askDeadline' }], settle);
    expect(currentAsk(s)).toEqual({ kind: 'deadline' });
    s = run(s, [{ type: 'deadline', day: day(30) }], settle);
    expect(lastSaid(s)).toEqual([
      `A deadline of ${day(30)}, with the same words.`,
      `With 20 min a day, ${day(30)} is unlikely: about 70 of your 100 words would be memorized by then.`,
      'About 45 min a day would make it likely.',
      `With 20 min a day, ${day(50)} is realistic.`,
    ]);
    expect(proposalKinds(currentAsk(s))).toEqual([
      'accept',
      'moreMinutes',
      'laterDay',
      'noDeadline',
    ]);
    // More time: likely; saved with the spread its check simulated (what Today runs).
    s = run(s, [{ type: 'minutes', minutes: 45 }], settle);
    expect(lastSaid(s)).toEqual([
      'Sure, 45 min a day.',
      `${day(30)} works: with 45 min a day, 90 of your 100 words are likely memorized by then.`,
    ]);
    expect(goalToSave(s)?.deadline).toEqual({
      day: day(30),
      newWords: { kind: 'by', lastNewDay: day(24) },
    });
  });

  test('removing the deadline goes back to the plan at its own pace', () => {
    const { settle } = engine({ 20: {} }, { check: unlikely });
    const s = run(
      settle(pick(start())),
      [{ type: 'deadline', day: day(30) }, { type: 'noDeadline' }],
      settle,
    );
    expect(s.draft.deadline).toBeNull();
    expect(goalToSave(s)?.deadline).toBeNull();
    expect(lastSaid(s).slice(0, 2)).toEqual([
      'No deadline, then: the plan goes at its own pace.',
      'All 100 words are in your plan. About 20 min a day is enough to memorize 90% of them (90 words).',
    ]);
  });
});

describe('after the plan is accepted', () => {
  test('a change shows the card again with the new plan, without asking anything twice', () => {
    const { settle } = engine({ 20: {}, 15: { reached: { likely: day(45), late: day(50) } } });
    let s = run(
      settle(pick(start())),
      [{ type: 'accept' }, { type: 'reminders', times: ['07:30'] }],
      settle,
    );
    s = run(s, [{ type: 'changeTime' }, { type: 'minutes', minutes: 15 }], settle);
    expect(currentAsk(s)).toEqual({ kind: 'card' });
    expect(keysOf(s).filter((k) => k === 'askReminders')).toHaveLength(1);
    expect(goalToSave(s)).toMatchObject({ minutes: 15, reminderTimes: ['07:30'] });
  });
});

describe('typed messages', () => {
  test('a question with a value is previewed, never applied without "Change it"', () => {
    const { settle } = engine({ 20: {}, 10: { reached: { likely: day(60), late: day(70) } } });
    let s = settle(pick(start()));
    s = settle(
      converse(s, { type: 'whatIf', text: 'what about 10 min?', minutes: 10, clarify: false }),
    );
    expect(s.draft.minutes).toBeNull();
    expect(currentAsk(s)?.kind).toBe('whatIf');
    s = converse(s, { type: 'whatIfNo' });
    expect(s.draft.minutes).toBeNull();
    expect(currentAsk(s)?.kind).toBe('proposal');
  });

  test("the AI's words open the coach's message, and the plan's numbers follow", () => {
    const { settle } = engine({ 20: {}, 15: { reached: { likely: day(45), late: day(50) } } });
    let s = settle(pick(start()));
    s = settle(converse(s, { type: 'minutes', minutes: 15, text: 'only 15' }, { reply: 'Sure.' }));
    const last = s.entries[s.entries.length - 1];
    expect(last.from === 'coach' && last.lines[0]).toEqual({
      key: 'aiReply',
      params: { text: 'Sure.' },
    });
  });

  test('the same value again changes nothing and says so', () => {
    const { settle } = engine({ 20: {} });
    let s = settle(pick(start()));
    s = converse(s, { type: 'values', text: 'no deadline', deadline: null });
    expect(lastSaid(s)).toEqual(["That's already your plan."]);
    expect(nextWork(s)).toBeNull();
  });
});

// M4.1 (approved 2026-12-11): the conversation keeps a ledger of who decided each value; the
// draft the plan is worked out for is always the ledger's values (no visible change).
describe('the ledger behind the conversation', () => {
  const inSync = (s: ConversationState) => expect(s.draft).toEqual(valuesOf(s.ledger));
  const learnerEntry = (s: ConversationState) =>
    [...s.entries].reverse().find((e) => e.from === 'learner')!.id;

  test('who decided the time: the learner (tapped), delegated (typed), the coach (tapped)', () => {
    const { settle } = engine({ 10: {}, 20: {} });
    let s = settle(pick(start()));
    inSync(s);
    expect(s.ledger.places).toMatchObject({ value: ['f1'], origin: 'learner', confirmed: true });
    expect(s.ledger.minutes.origin).toBe('default');
    s = settle(converse(s, { type: 'minutes', minutes: 10 }));
    inSync(s);
    expect(s.ledger.minutes).toEqual({
      value: 10,
      origin: 'learner',
      confirmed: true,
      turn: learnerEntry(s),
    });
    s = settle(converse(s, { type: 'recommended', text: 'you decide' }));
    inSync(s);
    expect(s.ledger.minutes).toMatchObject({ value: null, origin: 'delegated' });
    s = settle(converse(s, { type: 'minutes', minutes: 10 }));
    s = settle(converse(s, { type: 'recommended' }));
    expect(s.ledger.minutes).toMatchObject({ value: null, origin: 'coach', confirmed: true });
  });

  test("accepting: the coach's time becomes confirmed as the coach's; reminders asked once", () => {
    const { settle } = engine({ 20: {}, 10: {} });
    let s = settle(pick(start()));
    s = converse(s, { type: 'accept' });
    expect(s.ledger.minutes).toMatchObject({ value: null, origin: 'coach', confirmed: true });
    expect(currentAsk(s)?.kind).toBe('reminders');
    s = converse(s, { type: 'reminders', times: [] });
    inSync(s);
    expect(s.ledger.reminders).toMatchObject({ value: [], origin: 'learner' });
    // Decided: changing the time and accepting again doesn't ask about reminders again.
    s = settle(converse(s, { type: 'minutes', minutes: 10 }));
    s = converse(s, { type: 'accept' });
    expect(keysOf(s).filter((k) => k === 'askReminders')).toHaveLength(1);
  });

  test('a what-if\'s values wait as suggestions; "Change it" makes them the learner\'s', () => {
    const { settle } = engine({ 20: {}, 10: {} });
    let s = settle(pick(start()));
    s = settle(converse(s, { type: 'whatIf', text: '10分なら？', minutes: 10, clarify: false }));
    inSync(s);
    expect(s.draft.minutes).toBeNull(); // not applied
    expect(s.ledger.suggestions.minutes).toMatchObject({ value: 10, confirmed: false });
    s = settle(converse(s, { type: 'whatIfYes' }));
    inSync(s);
    expect(s.ledger.minutes).toMatchObject({ value: 10, origin: 'learner', confirmed: true });
    expect(s.ledger.suggestions).toEqual({});
  });

  test('"Keep my plan" after a what-if drops the suggestion', () => {
    const { settle } = engine({ 20: {}, 10: {} });
    let s = settle(pick(start()));
    s = settle(
      converse(s, { type: 'whatIf', text: 'what about 10?', minutes: 10, clarify: false }),
    );
    s = converse(s, { type: 'whatIfNo' });
    expect(s.ledger.suggestions).toEqual({});
    expect(s.ledger.minutes.origin).toBe('default');
  });

  test('going back restores the earlier decisions with their origins', () => {
    const { settle } = engine({ 20: {}, 10: {}, 30: {} });
    let s = settle(pick(start()));
    s = settle(converse(s, { type: 'minutes', minutes: 10 }));
    const before = s.ledger;
    s = settle(converse(s, { type: 'minutes', minutes: 30 }));
    s = settle(converse(s, { type: 'back', text: 'go back' }));
    inSync(s);
    expect(s.ledger).toEqual(before);
  });

  test("values typed together are all recorded as the learner's", () => {
    const { settle } = engine({ 20: {}, 15: {} });
    let s = settle(pick(start()));
    s = settle(
      converse(s, {
        type: 'values',
        text: '15分、3月1日まで、朝7時に',
        minutes: 15,
        deadline: '2027-03-01',
        reminderTimes: ['07:00'],
      }),
    );
    inSync(s);
    for (const slot of ['minutes', 'deadline', 'reminders'] as const) {
      expect(s.ledger[slot]).toMatchObject({ origin: 'learner', confirmed: true });
    }
  });

  test('preferences the AI remembers are kept as inferred, from the message they came with', () => {
    const { settle } = engine({ 20: {} });
    let s = settle(pick(start()));
    s = converse(
      s,
      { type: 'say', text: 'I get tired quickly' },
      { reply: 'Got it.', remember: ['prefersShortSessions'] },
    );
    expect(s.ledger.preferences).toEqual([
      { kind: 'prefersShortSessions', origin: 'inferred', turn: learnerEntry(s) },
    ]);
    inSync(s);
  });
});

test('a plan that cannot be worked out offers to try again (no estimate shown)', () => {
  let s = pick(start());
  s = converse(s, { type: 'planFailed', request: nextWork(s)!.request });
  expect(currentAsk(s)).toEqual({ kind: 'retry' });
  expect(lastSaid(s)).toEqual([
    '駅: 100 words, all new to you.',
    "Sorry, I couldn't work out the plan just now.",
  ]);
  const { settle } = engine({ 20: {} });
  s = settle(converse(s, { type: 'retry' }));
  expect(currentAsk(s)?.kind).toBe('proposal');
});

test('every line the coach can say renders in both languages', () => {
  const en = i18n.getResourceBundle('en', 'translation').planCoach as Record<string, string>;
  const ja = i18n.getResourceBundle('ja', 'translation').planCoach as Record<string, string>;
  const base = (key: string) => key.replace(/_(one|other)$/u, '');
  const enKeys = new Set(Object.keys(en).map(base));
  const jaKeys = new Set(Object.keys(ja).map(base));
  expect([...enKeys].sort()).toEqual([...jaKeys].sort());
  // Every line said in the tests above, rendered in both languages (never the bare key).
  expect(seen.size).toBeGreaterThan(30);
  for (const line of seen.values()) {
    for (const lang of ['en', 'ja'] as const) {
      const text = lineText(line, i18n.getFixedT(lang), formatDay);
      expect({ key: line.key, lang, raw: text.startsWith('planCoach.') }).toEqual({
        key: line.key,
        lang,
        raw: false,
      });
    }
  }
});
