// The coach with all-word plans (P4b, approved 2026-12-10), with made-up plans whose numbers are
// known. Requirements:
// - new goals aim at every word: the request and the saved goal are for all words;
// - the plan says the daily time, when 90% and 95% are likely memorized (milestones), and when
//   every word is (a month-level period), never "100% of them"; 95% by month too (P7: its runs
//   can split into an early and a late group, so one day would claim too much);
// - the efficient plan by default; the faster-progress plan is offered only when the plan has
//   one (most words meaningfully sooner), said as such: all words take about as long;
// - otherwise more time is not suggested, and the coach says why the last words take as long;
// - a provisional record that looks worse than usual: every date is a typical learner's, said
//   as provisional, and every daily time offered has its own dates;
// - no date: the real reason (this daily time, or no time within a year), never a made-up date.
import { i18n } from '@/lib/i18n';

import { addDays, type DayKey } from '../goalPlan';
import type { DeadlineCheck } from '../deadline';
import type { AllWordDetails, MemorizationPlan, Milestones, Pace } from '../memorizationPlan';
import {
  converse,
  currentAsk,
  goalToSave,
  initialState,
  nextWork,
  type Ask,
  type ConversationState,
  type Event,
  type Line,
  type PlanRequest,
  type PlanResult,
} from './planConversation';
import { lineText } from './planText';

const TODAY: DayKey = '2026-12-09';
const day = (n: number) => addDays(TODAY, n);
const SELECTION = { name: '駅', words: 100, notStarted: 100 };

const milestones = (
  d90: number | null,
  d95: number | null,
  all: [number, number] | null,
): Milestones => ({
  firstLearning: { likely: day(10), late: day(11) },
  held90: d90 === null ? null : { likely: day(d90), late: day(d90 + 3) },
  held95: d95 === null ? null : { likely: day(d95), late: day(d95 + 5) },
  all: all === null ? null : { likely: day(all[0]), late: day(all[1]) },
});
const pace = (minutes: number, m: Milestones): Pace => ({ minutes, milestones: m });

type Fake = {
  milestones: Record<number, Milestones>;
  recommended?: number;
  faster?: number | null;
  basis?: 'own' | 'typical';
  recommendation?: MemorizationPlan['recommendation'];
  confidence?: 'personal' | 'provisional';
  check?: (minutes: number, deadline: DayKey) => DeadlineCheck & { beforeEarliest: boolean };
  /** Other words' answers today, and the minutes they take (8 s each). */
  otherToday?: number;
};

function engine(fake: Fake) {
  const recommended = fake.recommended ?? 15;
  const planFor = (request: PlanRequest): PlanResult => {
    const minutes = request.minutes ?? recommended;
    const chosen = fake.milestones[minutes];
    const details: AllWordDetails = {
      basis: fake.basis ?? 'own',
      efficient:
        fake.recommendation === 'routine' ? null : pace(recommended, fake.milestones[recommended]),
      chosen: pace(minutes, chosen),
      faster: fake.faster ? pace(fake.faster, fake.milestones[fake.faster]) : null,
    };
    const plan: MemorizationPlan = {
      target: request.target,
      totalWords: 100,
      earliest: null,
      recommendation: fake.recommendation ?? 'efficient',
      recommendedMinutes: recommended,
      minutes,
      reached: chosen.all,
      moreTimeHelps: !!fake.faster && minutes < fake.faster,
      typical: null,
      reviews: {
        goalDueToday: 0,
        otherAnswersToday: fake.otherToday ?? 0,
        otherShareToday: Math.min(1, ((fake.otherToday ?? 0) * 8) / (minutes * 60)),
      },
      deadline: request.deadline && fake.check ? fake.check(minutes, request.deadline) : null,
      allWords: details,
    };
    return { plan, confidence: fake.confidence ?? 'personal' };
  };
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
              explanation: { limits: ['consolidation'], typical: null, reviewSooner: null },
            });
    }
    return record(next);
  };
  return { planFor, settle };
}

const seen = new Map<string, Line>();
const record = (state: ConversationState) => {
  for (const e of state.entries) {
    if (e.from === 'coach')
      for (const l of e.lines) if (l.key !== 'aiReply') seen.set(JSON.stringify(l), l);
  }
  return state;
};

const start = () => converse(initialState(TODAY, 90), { type: 'start', cards: 120 });
const pick = (state: ConversationState) =>
  converse(state, { type: 'places', placeIds: ['f1'], selection: SELECTION });
const t = i18n.getFixedT('en');
const formatDay = (d: DayKey) => d;
const formatPeriod = (r: { likely: DayKey; late: DayKey | null }) => `${r.likely}..${r.late}`;
function lastSaid(state: ConversationState): string[] {
  record(state);
  const entry = [...state.entries].reverse().find((e) => e.from === 'coach');
  return entry && entry.from === 'coach'
    ? entry.lines.map((l) => lineText(l, t, formatDay, formatPeriod))
    : [];
}
const proposal = (ask: Ask | null) => (ask?.kind === 'proposal' ? ask.options : null);
const run = (
  state: ConversationState,
  events: Event[],
  settle: (s: ConversationState) => ConversationState,
) => events.reduce((s, e) => settle(converse(s, e)), state);

/** 15 min recommended; 30 min brings 90% and 95% weeks sooner, all words about as late. */
const TWO_PACES: Fake = {
  milestones: {
    5: milestones(120, 240, null),
    10: milestones(95, 160, [240, 290]),
    15: milestones(88, 142, [259, 303]),
    30: milestones(50, 114, [219, 259]),
    60: milestones(40, 103, [201, 245]),
  },
  recommended: 15,
  faster: 30,
};

describe('new goals aim at every word', () => {
  test('the plan is asked for all words, and the goal saved is an all-word goal', () => {
    const { settle } = engine(TWO_PACES);
    let s = pick(start());
    expect(nextWork(s)?.request).toEqual({
      placeIds: ['f1'],
      minutes: null,
      deadline: null,
      target: 1,
    });
    s = run(settle(s), [{ type: 'accept' }], settle);
    s = converse(s, { type: 'reminders', times: [] });
    expect(goalToSave(s)).toMatchObject({ target: 1, minutes: 15, deadline: null });
  });

  test('the plan: the time, 90% and 95% as milestones, all words by period; never "100% of them"', () => {
    const { settle } = engine({ ...TWO_PACES, faster: null });
    const s = settle(pick(start()));
    const said = lastSaid(s);
    expect(said).toEqual([
      '駅: 100 words, all new to you.',
      'This plan covers all 100 words. I recommend 15 min a day.',
      `You'll likely have 90% of them memorized around ${day(88)}, and 95% around ${day(95 + 47)}..${day(95 + 47 + 5)}.`,
      `Every word should be memorized around ${day(259)}..${day(303)}.`,
      "More time a day wouldn't bring the last words much sooner: memories need days between reviews to settle.",
    ]);
    expect(said.join(' ')).not.toContain('100%');
    expect(proposal(currentAsk(s))?.map((o) => o.kind)).toEqual(['accept', 'lessTime', 'deadline']);
  });
});

describe("other words' reviews today", () => {
  // Today gives reviews the daily time first (the forecast too), so new words wait while the
  // rest of the library catches up: the coach says so when they take a large part of the day.
  test('a large share of the day: said, with the count, and that the dates include it', () => {
    const { settle } = engine({ ...TWO_PACES, faster: null, otherToday: 40 }); // 5 of 15 min
    const said = lastSaid(settle(pick(start())));
    expect(said).toContain(
      'Today you also have about 40 reviews of other words. Reviews come first, so at 15 min a day new words will wait a little at first. The dates above include this.',
    );
  });
  test('more than the whole daily time: new words start once the reviews are caught up', () => {
    const { settle } = engine({ ...TWO_PACES, faster: null, otherToday: 156 }); // about 21 min
    const said = lastSaid(settle(pick(start())));
    expect(said).toContain(
      "Today you also have about 156 reviews of other words: more than 15 min. Reviews come first, so new words start once they're caught up. The dates above include this.",
    );
  });
  test('changing the daily time updates the dates and the explanation', () => {
    const { settle } = engine({ ...TWO_PACES, faster: null, otherToday: 40 }); // 5 of 15 min
    let s = settle(pick(start()));
    expect(lastSaid(s).join(' ')).toContain('at 15 min a day new words will wait');
    // At 60 min the 40 reviews take under a tenth of the day: no longer worth a note.
    s = run(s, [{ type: 'minutes', minutes: 60 }], settle);
    const said = lastSaid(s);
    expect(said.join(' ')).not.toContain('other words');
    expect(said).toContain(
      `You'll likely have 90% of them memorized around ${day(40)}, and 95% around ${day(103)}..${day(108)}.`,
    );
  });
  test('a small share (under 30% of the day), or none: nothing said', () => {
    for (const otherToday of [0, 30]) {
      const { settle } = engine({ ...TWO_PACES, faster: null, otherToday }); // 30: 4 of 15 min
      expect(lastSaid(settle(pick(start()))).join(' ')).not.toContain('other words');
    }
  });
});

describe('two paces', () => {
  test('the faster-progress plan is offered when the plan has one: most words sooner, all about as long', () => {
    const { settle } = engine(TWO_PACES);
    const s = settle(pick(start()));
    expect(lastSaid(s).at(-1)).toBe(
      `With 30 min a day you would memorize most words sooner (90% around ${day(50)}, 95% around ${day(114)}..${day(119)}), but every word would still take until about ${day(219)}..${day(259)}.`,
    );
    const options = proposal(currentAsk(s))!;
    expect(options).toContainEqual({ kind: 'moreMinutes', minutes: 30 });
    // Not the old "finish sooner" (a list of times): the one faster plan, one tap away.
    expect(options.map((o) => o.kind)).not.toContain('sooner');
  });

  test('choosing it keeps every word; its own plan offers no faster one', () => {
    const { settle } = engine(TWO_PACES);
    const s = run(settle(pick(start())), [{ type: 'minutes', minutes: 30 }], settle);
    expect(goalToSave(s)?.minutes).toBe(30);
    const said = lastSaid(s);
    expect(said[1]).toBe('At 30 min a day, this plan covers all 100 words.');
    expect(said.join(' ')).not.toContain('With 30 min a day you would');
    expect(proposal(currentAsk(s))?.map((o) => o.kind)).not.toContain('moreMinutes');
  });

  test('less time: every shorter time with its own milestones; a time without an all-word date says why', () => {
    const { settle } = engine(TWO_PACES);
    let s = settle(converse(settle(pick(start())), { type: 'lessTime' }));
    const ask = currentAsk(s);
    expect(ask?.kind).toBe('times');
    if (ask?.kind !== 'times') return;
    expect(
      ask.options.map((o) => [o.minutes, o.milestones?.held90?.likely ?? null, o.reached]),
    ).toEqual([
      [10, day(95), { likely: day(240), late: day(290) }],
      [5, day(120), null],
    ]);
    s = settle(converse(s, { type: 'minutes', minutes: 5 }));
    expect(lastSaid(s)).toContain(
      "At 5 min a day, memorizing every word within a year looks hard: there isn't enough time for new words and reviews.",
    );
  });
});

describe('provisional and unsure plans', () => {
  test("a typical learner's dates: said as provisional, and every time offered has its own dates", () => {
    const { settle } = engine({ ...TWO_PACES, basis: 'typical', confidence: 'provisional' });
    let s = settle(pick(start()));
    const said = lastSaid(s);
    expect(said[1]).toContain('provisional estimates based on a typical learner');
    expect(said.join(' ')).toContain(day(88)); // dates, not "no date yet"
    // Not the old one-off note as well.
    expect(said.join(' ')).not.toContain('first estimate');
    s = settle(converse(s, { type: 'lessTime' }));
    const ask = currentAsk(s);
    expect(ask?.kind === 'times' && ask.options.every((o) => o.milestones?.held90)).toBe(true);
  });

  test('no all-word date on a provisional record: too little history, never "unlikely within a year"', () => {
    const { settle } = engine({ ...TWO_PACES, confidence: 'provisional' });
    let s = settle(converse(settle(pick(start())), { type: 'lessTime' }));
    s = settle(converse(s, { type: 'minutes', minutes: 5 }));
    const said = lastSaid(s).join(' ');
    expect(said).toContain(
      "There isn't enough review history yet to estimate when every word will be memorized.",
    );
    expect(said).not.toContain('looks hard');
  });

  test('no time completes within a year: a routine, said as such, with the milestones it does reach', () => {
    const { settle } = engine({
      milestones: { 60: milestones(200, null, null), 45: milestones(230, null, null) },
      recommended: 60,
      recommendation: 'routine',
      faster: null,
    });
    const said = lastSaid(settle(pick(start())));
    expect(said).toEqual([
      '駅: 100 words, all new to you.',
      "Even at an hour a day, memorizing all 100 words within a year looks hard. Start with 60 min a day, and I'll update the plan as your reviews show how your memory develops.",
      `You'll likely have 90% of them memorized around ${day(200)}.`,
    ]);
  });
});

describe('deadlines', () => {
  const check =
    (likelihood: 'likely' | 'possible' | 'unlikely') =>
    (minutes: number, deadline: DayKey): DeadlineCheck & { beforeEarliest: boolean } => ({
      estimable: true,
      deadline,
      target: 1,
      newWords: { kind: 'ownPace' },
      forecast: { today: TODAY, horizon: 1, totalWords: 100, sampled: false, runs: [] },
      chance: likelihood === 'likely' ? 0.9 : 0.1,
      reachedChance: 0.9,
      likelihood,
      reason: likelihood === 'likely' ? null : 'consolidation',
      realistic: { coverage: 0.8, words: 80 },
      firstLearning: null,
      alternatives:
        likelihood === 'likely' ? [] : [{ kind: 'laterDay', day: day(303), chance: 0.8 }],
      beforeEarliest: false,
    });

  test('a likely deadline: every word by then', () => {
    const { settle } = engine({ ...TWO_PACES, check: check('likely') });
    const s = run(settle(pick(start())), [{ type: 'deadline', day: day(320) }], settle);
    expect(lastSaid(s)).toContain(
      `You should have every word memorized by ${day(320)} at 15 min a day.`,
    );
  });

  test('an unlikely one: what is realistic, why, and the later day the time gets', () => {
    const { settle } = engine({ ...TWO_PACES, check: check('unlikely') });
    const s = run(settle(pick(start())), [{ type: 'deadline', day: day(100) }], settle);
    const said = lastSaid(s).join(' ');
    expect(said).toContain('80');
    expect(proposal(currentAsk(s))).toContainEqual({ kind: 'laterDay', day: day(303) });
    expect(said).not.toContain('With the current plan, no deadline within a year looks likely.');
  });

  // P7 (approved 2026-12-11): a later day is offered only once the engine found it likely;
  // when no day within the year is, the coach says so instead of offering one.
  test('no later day within the year is likely: said honestly, none offered', () => {
    const none = (minutes: number, deadline: DayKey) => ({
      ...check('unlikely')(minutes, deadline),
      alternatives: [],
    });
    const { settle } = engine({ ...TWO_PACES, check: none });
    const s = run(settle(pick(start())), [{ type: 'deadline', day: day(100) }], settle);
    expect(lastSaid(s)).toContain('With the current plan, no deadline within a year looks likely.');
    expect(proposal(currentAsk(s))?.some((o) => o.kind === 'laterDay')).toBe(false);
  });
});

afterAll(() => {
  // Every line said renders in both languages, with every value filled in.
  for (const lng of ['en', 'ja']) {
    const tt = i18n.getFixedT(lng);
    for (const line of seen.values()) {
      const text = lineText(line, tt, formatDay, formatPeriod);
      expect(text).not.toMatch(/\{\{|planCoach\./);
    }
  }
});
