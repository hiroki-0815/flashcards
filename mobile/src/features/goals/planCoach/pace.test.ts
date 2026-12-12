// M4.3 (2026-12-12): the coach's pace from the engine's results and the learner's decisions.
// Requirements (docs/development-plan.md, M4 "Decide and calculate"; the M4.3 request):
// - exact instructions are kept; upper limits are respected;
// - "finish sooner" (said) uses the engine's faster-progress pace, never the longest time;
//   short sessions never get the shortest time; more time only for a meaningful benefit;
// - finish sooner within a limit: the best plan within it; when the limit rules the faster pace
//   out, the trade-off is reported (the reason), not hidden;
// - inferred preferences don't choose a pace.
import { addDays, type DayKey } from '../goalPlan';
import type { MemorizationPlan, Milestones } from '../memorizationPlan';
import { applyMoves, emptyLedger, type Ledger, type Move } from './ledger';
import { choosePace } from './pace';

const TODAY: DayKey = '2026-12-12';
const day = (n: number) => addDays(TODAY, n);
const range = (n: number) => ({ likely: day(n), late: day(n + 7) });
/** Milestones where 90% takes `d90` days (95% and every word later). */
const milestones = (d90: number): Milestones => ({
  firstLearning: range(20),
  held90: range(d90),
  held95: range(d90 + 30),
  all: range(d90 + 120),
});

/** The engine's plan at `minutes`: efficient 15 min, faster-progress 30 min (unless null). */
function plan(
  minutes: number,
  opts: { faster?: number | null; d90?: number; deadline?: boolean } = {},
): MemorizationPlan {
  const faster = opts.faster === undefined ? 30 : opts.faster;
  return {
    target: 1,
    totalWords: 300,
    earliest: range(30),
    recommendation: 'efficient',
    recommendedMinutes: 15,
    minutes,
    reached: range(200),
    moreTimeHelps: faster !== null,
    typical: null,
    reviews: { goalDueToday: 0, otherAnswersToday: 0, otherShareToday: 0 },
    deadline: null,
    allWords: {
      basis: 'own',
      efficient: { minutes: 15, milestones: milestones(120) },
      chosen: { minutes, milestones: milestones(opts.d90 ?? 120) },
      faster: faster === null ? null : { minutes: faster, milestones: milestones(70) },
    },
  };
}

const ledgerWith = (moves: Move[]): Ledger =>
  applyMoves(applyMoves(emptyLedger(1), [{ kind: 'places', placeIds: ['f1'] }], 1), moves, 2);
const said = (preference: 'wantsToFinishSooner' | 'prefersShortSessions'): Move => ({
  kind: 'preference',
  preference,
  origin: 'learner',
});
const guessed = (preference: 'wantsToFinishSooner' | 'prefersShortSessions'): Move => ({
  kind: 'preference',
  preference,
  origin: 'inferred',
});
const limit = (value: number): Move => ({
  kind: 'set',
  slot: 'limit',
  value,
  certainty: 'firm',
  origin: 'learner',
});
const exact = (value: number): Move => ({
  kind: 'set',
  slot: 'minutes',
  value,
  certainty: 'firm',
  origin: 'learner',
});
const none = () => null;

describe('exact instructions', () => {
  test('an exact time is never changed, whatever the preferences', () => {
    const ledger = ledgerWith([exact(10), said('wantsToFinishSooner')]);
    expect(choosePace(TODAY, ledger, plan(10), none)).toEqual({ kind: 'engine' });
  });
});

describe('finishing sooner', () => {
  test('said: the faster-progress pace (not the longest time)', () => {
    const step = choosePace(TODAY, ledgerWith([said('wantsToFinishSooner')]), plan(15), none);
    expect(step).toEqual({
      kind: 'pace',
      pace: { minutes: 30, reason: 'faster', recommended: 15, faster: 30, limit: null },
    });
  });

  test('inferred: the engine keeps its time (the faster pace is only offered)', () => {
    const ledger = ledgerWith([guessed('wantsToFinishSooner')]);
    expect(choosePace(TODAY, ledger, plan(15), none)).toEqual({ kind: 'engine' });
  });

  test('when the engine finds no meaningfully faster pace, no more time is proposed', () => {
    const ledger = ledgerWith([said('wantsToFinishSooner')]);
    expect(choosePace(TODAY, ledger, plan(15, { faster: null }), none)).toEqual({
      kind: 'engine',
    });
  });
});

describe('short sessions', () => {
  test('said or inferred: the efficient time, never the shortest', () => {
    for (const move of [said('prefersShortSessions'), guessed('prefersShortSessions')]) {
      expect(choosePace(TODAY, ledgerWith([move]), plan(15), none)).toEqual({ kind: 'engine' });
    }
  });
});

describe('upper limits', () => {
  test("the engine's time within the limit: kept", () => {
    expect(choosePace(TODAY, ledgerWith([limit(20)]), plan(15), none)).toEqual({ kind: 'engine' });
  });

  test("the engine's time above the limit: the limit, with the reason", () => {
    expect(choosePace(TODAY, ledgerWith([limit(10)]), plan(15), none)).toEqual({
      kind: 'pace',
      pace: { minutes: 10, reason: 'limit', recommended: 15, faster: 30, limit: 10 },
    });
  });

  test('a deadline plan above the limit: the deadline is checked at the limit', () => {
    const ledger = ledgerWith([limit(20)]);
    expect(choosePace(TODAY, ledger, plan(45), none)).toMatchObject({
      kind: 'pace',
      pace: { minutes: 20, reason: 'limit' },
    });
  });
});

describe('finishing sooner within a limit', () => {
  const ledger = ledgerWith([said('wantsToFinishSooner'), limit(20)]);

  test('the faster pace fits: it is used', () => {
    const roomy = ledgerWith([said('wantsToFinishSooner'), limit(45)]);
    expect(choosePace(TODAY, roomy, plan(15), none)).toMatchObject({
      pace: { minutes: 30, reason: 'faster' },
    });
  });

  test('the faster pace is above the limit: the plan at the limit is worked out first', () => {
    expect(choosePace(TODAY, ledger, plan(15), none)).toEqual({ kind: 'check', minutes: 20 });
  });

  test('the limit is meaningfully sooner than the efficient time: the limit', () => {
    const at = (m: number) => (m === 20 ? plan(20, { d90: 80 }) : null);
    expect(choosePace(TODAY, ledger, plan(15), at)).toEqual({
      kind: 'pace',
      pace: { minutes: 20, reason: 'fasterWithinLimit', recommended: 15, faster: 30, limit: 20 },
    });
  });

  test('the limit is not meaningfully sooner: the efficient time, and the trade-off is said', () => {
    const at = (m: number) => (m === 20 ? plan(20, { d90: 118 }) : null);
    expect(choosePace(TODAY, ledger, plan(15), at)).toEqual({
      kind: 'pace',
      pace: {
        minutes: null,
        reason: 'notFasterWithinLimit',
        recommended: 15,
        faster: 30,
        limit: 20,
      },
    });
  });

  test('the limit is below even the efficient time: the limit', () => {
    const tight = ledgerWith([said('wantsToFinishSooner'), limit(10)]);
    expect(choosePace(TODAY, tight, plan(15), none)).toMatchObject({
      pace: { minutes: 10, reason: 'limit' },
    });
  });
});

test('a limit only suggested (tentative) is not respected as one yet', () => {
  const ledger = ledgerWith([
    { kind: 'set', slot: 'limit', value: 10, certainty: 'hedged', origin: 'learner' },
  ]);
  expect(choosePace(TODAY, ledger, plan(15), none)).toEqual({ kind: 'engine' });
});
