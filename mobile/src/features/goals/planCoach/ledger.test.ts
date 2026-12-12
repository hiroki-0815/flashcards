// M4.1 (approved 2026-12-11): the conversation's ledger. Requirements (docs/development-plan.md,
// M4 "Decide and calculate"):
// - each decision keeps its origin apart from its value and whether the learner confirmed it;
//   the engine's resolved value is never written over a delegated decision;
// - within one message the last firm value for a slot wins (a correction); a learner's value
//   replaces any earlier one (a change of mind);
// - an inferred value never replaces anything and never takes effect unconfirmed; hedged
//   values wait for the learner's yes; confirming keeps who suggested it;
// - delegating every open slot leaves the learner's own values as they are;
// - hypothetical questions, comparisons, dissatisfaction, questions and chat change nothing
//   (a number in a message is not a change by itself);
// - preferences keep their origin: a learner's beats an inferred one, the later learner
//   statement wins a conflict, and each kind is kept once.
import {
  applyMoves,
  emptyLedger,
  isOpen,
  preferenceKinds,
  previewValues,
  valuesOf,
  type Ledger,
  type Move,
} from './ledger';

const fresh = (): Ledger => applyMoves(emptyLedger(1), [{ kind: 'places', placeIds: ['f1'] }], 1);
const said = (slot: 'minutes', value: number, certainty: 'firm' | 'hedged' = 'firm'): Move => ({
  kind: 'set',
  slot,
  value,
  certainty,
  origin: 'learner',
});
const inferred = (value: number): Move => ({
  kind: 'set',
  slot: 'minutes',
  value,
  certainty: 'firm',
  origin: 'inferred',
});

describe('decisions keep their origin apart from their value', () => {
  test('nothing decided yet: every slot open, the defaults in effect', () => {
    const ledger = emptyLedger(1);
    expect(valuesOf(ledger)).toEqual({
      placeIds: null,
      minutes: null,
      deadline: null,
      reminderTimes: null,
      limit: null,
      target: 1,
    });
    for (const slot of ['minutes', 'deadline', 'reminders', 'limit'] as const) {
      expect(isOpen(ledger, slot)).toBe(true);
      expect(ledger[slot]).toMatchObject({ origin: 'default', confirmed: false, turn: null });
    }
  });

  test("a learner's value: in effect, confirmed, theirs, with the turn it came from", () => {
    const ledger = applyMoves(fresh(), [said('minutes', 15)], 4);
    expect(ledger.minutes).toEqual({ value: 15, origin: 'learner', confirmed: true, turn: 4 });
    expect(isOpen(ledger, 'minutes')).toBe(false);
  });

  test('a delegated time stays "the engine decides": its resolved value is never written in', () => {
    const ledger = applyMoves(fresh(), [{ kind: 'delegate', slots: ['minutes'] }], 3);
    expect(ledger.minutes).toEqual({ value: null, origin: 'delegated', confirmed: true, turn: 3 });
    expect(valuesOf(ledger).minutes).toBeNull();
  });

  test("taking the coach's recommendation: the coach's choice, confirmed by the learner", () => {
    const ledger = applyMoves(fresh(), [{ kind: 'takeRecommendation', slot: 'minutes' }], 3);
    expect(ledger.minutes).toEqual({ value: null, origin: 'coach', confirmed: true, turn: 3 });
  });

  test('clearing a slot makes it open again', () => {
    const ledger = applyMoves(
      fresh(),
      [said('minutes', 15), { kind: 'clear', slot: 'minutes' }],
      5,
    );
    expect(isOpen(ledger, 'minutes')).toBe(true);
    expect(valuesOf(ledger).minutes).toBeNull();
  });
});

describe('corrections and changes of mind', () => {
  test('within one message, the last firm value wins ("15, no, 20")', () => {
    const ledger = applyMoves(fresh(), [said('minutes', 15), said('minutes', 20)], 2);
    expect(ledger.minutes.value).toBe(20);
  });

  test("a later message's value replaces an earlier one", () => {
    let ledger = applyMoves(fresh(), [said('minutes', 15)], 2);
    ledger = applyMoves(ledger, [said('minutes', 30)], 6);
    expect(ledger.minutes).toEqual({ value: 30, origin: 'learner', confirmed: true, turn: 6 });
  });

  test('delegating after giving a time, then giving one again: each replaces the last', () => {
    let ledger = applyMoves(fresh(), [said('minutes', 15)], 2);
    ledger = applyMoves(ledger, [{ kind: 'delegate', slots: ['minutes'] }], 4);
    expect(ledger.minutes).toMatchObject({ value: null, origin: 'delegated' });
    ledger = applyMoves(ledger, [said('minutes', 10)], 6);
    expect(ledger.minutes).toMatchObject({ value: 10, origin: 'learner' });
  });

  test('a deadline, then none after all: no deadline, as the learner said', () => {
    let ledger = applyMoves(
      fresh(),
      [
        {
          kind: 'set',
          slot: 'deadline',
          value: '2027-03-01',
          certainty: 'firm',
          origin: 'learner',
        },
      ],
      2,
    );
    ledger = applyMoves(
      ledger,
      [{ kind: 'set', slot: 'deadline', value: null, certainty: 'firm', origin: 'learner' }],
      4,
    );
    expect(ledger.deadline).toEqual({ value: null, origin: 'learner', confirmed: true, turn: 4 });
  });
});

describe('suggestions wait for the learner', () => {
  test("an inferred time never replaces the learner's: it waits as a suggestion", () => {
    const ledger = applyMoves(applyMoves(fresh(), [said('minutes', 15)], 2), [inferred(5)], 4);
    expect(ledger.minutes.value).toBe(15);
    expect(valuesOf(ledger).minutes).toBe(15);
    expect(ledger.suggestions.minutes).toMatchObject({ value: 5, origin: 'inferred' });
  });

  test('an inferred time on an open slot is still only a suggestion', () => {
    const ledger = applyMoves(fresh(), [inferred(5)], 2);
    expect(isOpen(ledger, 'minutes')).toBe(true);
    expect(valuesOf(ledger).minutes).toBeNull();
    expect(previewValues(ledger).minutes).toBe(5);
  });

  test('a hedged value ("20ぐらいかな") waits; confirmed, it is the learner\'s', () => {
    let ledger = applyMoves(fresh(), [said('minutes', 20, 'hedged')], 2);
    expect(valuesOf(ledger).minutes).toBeNull();
    ledger = applyMoves(ledger, [{ kind: 'confirm' }], 4);
    expect(ledger.minutes).toEqual({ value: 20, origin: 'learner', confirmed: true, turn: 2 });
    expect(ledger.suggestions).toEqual({});
  });

  test('a confirmed inferred value keeps its origin (inferred), now confirmed', () => {
    const ledger = applyMoves(fresh(), [inferred(10), { kind: 'confirm' }], 3);
    expect(ledger.minutes).toMatchObject({ value: 10, origin: 'inferred', confirmed: true });
  });

  test('rejected suggestions are dropped and nothing changes', () => {
    const ledger = applyMoves(fresh(), [said('minutes', 20, 'hedged'), { kind: 'reject' }], 2);
    expect(ledger.suggestions).toEqual({});
    expect(isOpen(ledger, 'minutes')).toBe(true);
  });

  test('a firm value for the slot replaces its waiting suggestion', () => {
    const ledger = applyMoves(fresh(), [said('minutes', 20, 'hedged'), said('minutes', 15)], 2);
    expect(ledger.suggestions.minutes).toBeUndefined();
    expect(ledger.minutes.value).toBe(15);
  });

  test('confirming only some slots leaves the others waiting', () => {
    const ledger = applyMoves(
      fresh(),
      [
        said('minutes', 20, 'hedged'),
        {
          kind: 'set',
          slot: 'deadline',
          value: '2027-03-01',
          certainty: 'hedged',
          origin: 'learner',
        },
        { kind: 'confirm', slots: ['deadline'] },
      ],
      2,
    );
    expect(ledger.deadline.value).toBe('2027-03-01');
    expect(ledger.suggestions.minutes).toMatchObject({ value: 20 });
  });
});

describe('delegation', () => {
  test("delegating every open slot leaves the learner's own values", () => {
    const ledger = applyMoves(
      applyMoves(fresh(), [said('minutes', 15)], 2),
      [{ kind: 'delegate', slots: 'open' }],
      4,
    );
    expect(ledger.minutes).toMatchObject({ value: 15, origin: 'learner' });
    expect(ledger.deadline).toMatchObject({ value: null, origin: 'delegated', confirmed: true });
    // Delegated reminders: none (they can be added later), so they aren't asked about.
    expect(ledger.reminders).toMatchObject({ value: [], origin: 'delegated' });
    expect(isOpen(ledger, 'reminders')).toBe(false);
  });

  test("delegating a slot explicitly replaces the learner's value and its suggestion", () => {
    const ledger = applyMoves(
      applyMoves(fresh(), [said('minutes', 15), said('minutes', 25, 'hedged')], 2),
      [{ kind: 'delegate', slots: ['minutes'] }],
      4,
    );
    expect(ledger.minutes).toMatchObject({ value: null, origin: 'delegated' });
    expect(ledger.suggestions.minutes).toBeUndefined();
  });
});

describe('moves that change nothing', () => {
  test('a hypothetical, a comparison, dissatisfaction, a question, chat: no change', () => {
    const before = applyMoves(fresh(), [said('minutes', 15)], 2);
    const moves: Move[] = [
      { kind: 'hypothetical', values: { minutes: 10 } },
      { kind: 'compare', values: [{ minutes: 10 }, { minutes: 20 }] },
      { kind: 'dissatisfied', about: 'time' },
      { kind: 'question', topic: 'fsrs' },
      { kind: 'chat' },
      { kind: 'unclear' },
    ];
    expect(applyMoves(before, moves, 4)).toEqual(before);
  });
});

describe('accepting the plan', () => {
  test("what nobody chose becomes the coach's, confirmed; the learner's stays theirs; reminders stay open", () => {
    const ledger = applyMoves(
      applyMoves(fresh(), [said('minutes', 15)], 2),
      [{ kind: 'acceptPlan' }],
      5,
    );
    expect(ledger.minutes).toEqual({ value: 15, origin: 'learner', confirmed: true, turn: 2 });
    expect(ledger.deadline).toEqual({ value: null, origin: 'coach', confirmed: true, turn: 5 });
    expect(isOpen(ledger, 'reminders')).toBe(true);
  });
});

describe('preferences', () => {
  const pref = (
    preference:
      'prefersOwnPace' | 'prefersDeadline' | 'prefersShortSessions' | 'wantsToFinishSooner',
    origin: 'learner' | 'inferred',
  ): Move => ({
    kind: 'preference',
    preference,
    origin,
  });

  test("an inferred preference never replaces a learner's conflicting one", () => {
    const ledger = applyMoves(
      fresh(),
      [pref('prefersOwnPace', 'learner'), pref('prefersDeadline', 'inferred')],
      2,
    );
    expect(ledger.preferences).toEqual([{ kind: 'prefersOwnPace', origin: 'learner', turn: 2 }]);
  });

  test('the later learner statement wins a conflict (a change of mind)', () => {
    let ledger = applyMoves(fresh(), [pref('prefersOwnPace', 'learner')], 2);
    ledger = applyMoves(ledger, [pref('prefersDeadline', 'learner')], 4);
    expect(preferenceKinds(ledger)).toEqual(['prefersDeadline']);
  });

  test('a learner saying what was inferred makes it theirs; each kind is kept once', () => {
    const ledger = applyMoves(
      fresh(),
      [
        pref('prefersShortSessions', 'inferred'),
        pref('prefersShortSessions', 'learner'),
        pref('prefersShortSessions', 'inferred'),
      ],
      2,
    );
    expect(ledger.preferences).toEqual([
      { kind: 'prefersShortSessions', origin: 'learner', turn: 2 },
    ]);
  });

  test('preferences that can both hold are both kept (sooner and short sessions are balanced later)', () => {
    const ledger = applyMoves(
      fresh(),
      [pref('wantsToFinishSooner', 'learner'), pref('prefersShortSessions', 'learner')],
      2,
    );
    expect(preferenceKinds(ledger)).toEqual(['wantsToFinishSooner', 'prefersShortSessions']);
  });

  test('preferences never change a value by themselves', () => {
    const before = fresh();
    const after = applyMoves(before, [pref('wantsToFinishSooner', 'learner')], 2);
    expect(valuesOf(after)).toEqual(valuesOf(before));
  });
});

// M4.3 (2026-12-12): an upper limit ("30分まで") is its own decision, apart from an exact time.
describe('an upper limit on the daily time', () => {
  const limit = (value: number | null, certainty: 'firm' | 'hedged' = 'firm'): Move => ({
    kind: 'set',
    slot: 'limit',
    value,
    certainty,
    origin: 'learner',
  });

  test('is kept apart from the daily time, with its origin; the time stays open', () => {
    const ledger = applyMoves(fresh(), [limit(30)], 2);
    expect(ledger.limit).toEqual({ value: 30, origin: 'learner', confirmed: true, turn: 2 });
    expect(ledger.minutes.origin).toBe('default');
    expect(valuesOf(ledger)).toMatchObject({ minutes: null, limit: 30 });
  });

  test('an exact time within the limit keeps both', () => {
    const ledger = applyMoves(fresh(), [limit(30), said('minutes', 20)], 2);
    expect(valuesOf(ledger)).toMatchObject({ minutes: 20, limit: 30 });
  });

  test('a later exact time above the limit replaces it (the latest word wins)', () => {
    let ledger = applyMoves(fresh(), [limit(30)], 2);
    ledger = applyMoves(ledger, [said('minutes', 45)], 3);
    expect(ledger.minutes).toMatchObject({ value: 45, origin: 'learner' });
    expect(ledger.limit).toMatchObject({ value: null, origin: 'default' });
  });

  test('a later limit below the exact time gives the time back to the coach, within the limit', () => {
    let ledger = applyMoves(fresh(), [said('minutes', 45)], 2);
    ledger = applyMoves(ledger, [limit(30)], 3);
    expect(ledger.limit).toMatchObject({ value: 30, origin: 'learner' });
    expect(ledger.minutes).toMatchObject({ value: null, origin: 'default' });
  });

  test('a tentative or inferred limit only waits as a suggestion', () => {
    const hedged = applyMoves(fresh(), [limit(30, 'hedged')], 2);
    expect(hedged.limit.origin).toBe('default');
    expect(hedged.suggestions.limit).toMatchObject({ value: 30, confirmed: false });
    const guessed = applyMoves(
      fresh(),
      [{ kind: 'set', slot: 'limit', value: 15, certainty: 'firm', origin: 'inferred' }],
      2,
    );
    expect(guessed.limit.origin).toBe('default');
  });

  test('leaving everything open to the coach never sets or drops a limit', () => {
    const none = applyMoves(fresh(), [{ kind: 'delegate', slots: 'open' }], 2);
    expect(none.limit).toMatchObject({ value: null, origin: 'default' });
    const kept = applyMoves(fresh(), [limit(30), { kind: 'delegate', slots: 'open' }], 2);
    expect(kept.limit).toMatchObject({ value: 30, origin: 'learner' });
    expect(kept.minutes.origin).toBe('delegated');
  });

  test('clearing the limit: no limit, nobody decided', () => {
    const ledger = applyMoves(fresh(), [limit(30), { kind: 'clear', slot: 'limit' }], 2);
    expect(ledger.limit).toMatchObject({ value: null, origin: 'default' });
  });
});

describe('changing preferences', () => {
  test('"no rush" after "finish sooner" (both said): the later one wins', () => {
    const ledger = applyMoves(
      fresh(),
      [
        { kind: 'preference', preference: 'wantsToFinishSooner', origin: 'learner' },
        { kind: 'preference', preference: 'prefersOwnPace', origin: 'learner' },
      ],
      2,
    );
    expect(preferenceKinds(ledger)).toEqual(['prefersOwnPace']);
  });
});
