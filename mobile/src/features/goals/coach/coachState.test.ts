// Study Coach C1: the conversation rules. Requirements (approved redesign): the coach speaks
// first and leads; it acknowledges each answer with the learner's own numbers; it asks only
// what is still missing; answers can be changed at any time without starting over, and only
// what they affect is recalculated; a goal that does not fit gets an explanation and
// alternatives; nothing is final until the plan is confirmed. The planning engine is faked
// with simple visible rules (the real one is plugged in in C3).
import { addDays } from '../goalPlan';
import {
  coachStep,
  currentAsk,
  initialCoachState,
  nextQuestion,
  type CoachAnswers,
  type CoachEntry,
  type CoachEvent,
  type CoachFacts,
  type CoachState,
} from './coachState';

const TODAY = '2026-12-05';
type Place = { name: string; total: number; notStarted: number; dueToday: number };
let places: Record<string, Place>;
let library: CoachFacts['library'];
let overdue: number;

/** Fake engine: new cards spread evenly; the busiest day takes 2 min per new card a day + 1. */
function factsOf(answers: CoachAnswers): CoachFacts {
  const chosen = (answers.placeIds ?? []).map((id) => places[id]).filter(Boolean);
  const placeFacts = chosen.length
    ? {
        name: chosen.map((p) => p.name).join(' + '),
        total: chosen.reduce((s, p) => s + p.total, 0),
        notStarted: chosen.reduce((s, p) => s + p.notStarted, 0),
        dueToday: chosen.reduce((s, p) => s + p.dueToday, 0),
      }
    : null;
  let plan: CoachFacts['plan'] = null;
  if (placeFacts && answers.deadline) {
    const days = (Date.parse(answers.deadline) - Date.parse(TODAY)) / 86_400_000 + 1;
    // With fewer words, only the chosen ones are new (the fake keeps every started word).
    const notStarted = answers.words
      ? answers.words.length - (placeFacts.total - placeFacts.notStarted)
      : placeFacts.notStarted;
    const dailyNew = Math.ceil(notStarted / days);
    const busiest = dailyNew * 2 + 1;
    const fits = answers.minutes == null || busiest <= answers.minutes;
    plan = {
      days,
      dailyNew,
      busiestMinutes: busiest,
      overdueReviews: overdue,
      overdueMinutes: Math.ceil(overdue / 4),
      fits,
      minutesNeeded: fits ? null : busiest,
      earliestDeadline: fits ? null : addDays(answers.deadline, 7),
      todayNew: dailyNew,
      todayMinutes: busiest,
      words: answers.words?.length ?? placeFacts.total,
      fewer: null,
    };
    // Fewer words: as many new words as fit the minutes each day (minus the 1 min overhead).
    const perDay = Math.floor(((answers.minutes ?? 0) - 1) / 2);
    if (!fits && !answers.words && perDay > 0 && perDay * days < placeFacts.notStarted) {
      const count = placeFacts.total - placeFacts.notStarted + perDay * days;
      plan.fewer = {
        words: Array.from({ length: count }, (_, i) => `w${i}`),
        of: placeFacts.total,
      };
    }
  }
  return { library, places: placeFacts, plan };
}

beforeEach(() => {
  places = {
    station: { name: '駅', total: 30, notStarted: 18, dueToday: 4 },
    food: { name: '食べ物', total: 40, notStarted: 40, dueToday: 0 },
    old: { name: '復習', total: 12, notStarted: 0, dueToday: 0 },
    empty: { name: '空', total: 0, notStarted: 0, dueToday: 0 },
  };
  library = { total: 82, learned: 9, dueToday: 4 };
  overdue = 0;
});

const run = (...events: CoachEvent[]) =>
  events.reduce((state, event) => coachStep(state, event, factsOf), initialCoachState());
const answer = (
  change: CoachEvent & { type: 'answer' } extends { change: infer C } ? C : never,
  text: string | null = null,
): CoachEvent => ({
  type: 'answer',
  change,
  text,
});
const last = (state: CoachState) => state.entries.at(-1) as CoachEntry & { from: 'coach' };
const keys = (state: CoachState) => last(state).lines.map((l) => l.key);

const START: CoachEvent = { type: 'start' };
const STATION = answer({ placeIds: ['station'] });
const BY_DEC_20 = answer({ deadline: '2026-12-20' }); // 16 days: 18 new → 2 a day, busiest 5 min
const TEN_MIN = answer({ minutes: 10 });
const NO_REMINDERS = answer({ reminderTimes: [] });

describe('the coach leads', () => {
  test("it speaks first, with the learner's numbers, and asks what to memorize", () => {
    const state = run(START);
    expect(state.entries).toHaveLength(1);
    expect(last(state)).toMatchObject({
      from: 'coach',
      lines: [
        { key: 'greet', params: { count: 82, learned: 9 } },
        { key: 'greetDue', params: { count: 4 } },
        { key: 'askPlaces' },
      ],
      ask: { kind: 'question', slot: 'places' },
    });
  });

  test('no reviews due: no line about them', () => {
    library = { total: 82, learned: 9, dueToday: 0 };
    expect(keys(run(START))).toEqual(['greet', 'askPlaces']);
  });

  test('an empty library: it asks for cards first instead of a plan', () => {
    library = { total: 0, learned: 0, dueToday: 0 };
    expect(last(run(START))).toMatchObject({
      lines: [{ key: 'greetEmpty' }],
      ask: { kind: 'addCards' },
    });
  });

  test('each answer is acknowledged, then the next question comes in order', () => {
    let state = run(START, STATION);
    expect(last(state).lines).toEqual([
      { key: 'ackPlacesMixed', params: { name: '駅', count: 30, started: 12, notStarted: 18 } },
      { key: 'ackPlacesDue', params: { count: 4 } },
      { key: 'askDeadline' },
    ]);
    state = coachStep(state, BY_DEC_20, factsOf);
    expect(last(state).lines).toEqual([
      { key: 'ackDeadline', params: { date: '2026-12-20', days: 16, count: 2 } },
      // The busiest day needs 5 min: 5 min is recommended before the question.
      { key: 'recommendMinutes', params: { needed: 5, minutes: 5 } },
      { key: 'askMinutes' },
    ]);
    expect(last(state).ask).toEqual({ kind: 'question', slot: 'minutes', recommended: 5 });
    state = coachStep(state, TEN_MIN, factsOf);
    expect(last(state).lines).toEqual([
      { key: 'ackMinutesFit', params: { minutes: 10, busiest: 5 } },
      { key: 'askReminders' },
    ]);
    state = coachStep(state, NO_REMINDERS, factsOf);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'ackNoReminders' }, { key: 'planReady' }],
      ask: { kind: 'plan' },
    });
  });

  test("the learner's answers are in the conversation, typed text kept as typed", () => {
    const state = run(START, STATION, answer({ deadline: '2026-12-20' }, 'by the 20th'));
    expect(state.entries.map((e) => e.from)).toEqual([
      'coach',
      'learner',
      'coach',
      'learner',
      'coach',
    ]);
    expect(state.entries[1]).toMatchObject({ change: { placeIds: ['station'] }, text: null });
    expect(state.entries[3]).toMatchObject({
      change: { deadline: '2026-12-20' },
      text: 'by the 20th',
    });
    expect(state.entries.map((e) => e.id)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('personal acknowledgements', () => {
  test('all new, or all already started', () => {
    expect(last(run(START, answer({ placeIds: ['food'] }))).lines[0]).toEqual({
      key: 'ackPlacesNew',
      params: { name: '食べ物', count: 40 },
    });
    expect(last(run(START, answer({ placeIds: ['old'] }))).lines[0]).toEqual({
      key: 'ackPlacesAllStarted',
      params: { name: '復習', count: 12 },
    });
  });

  test('several places are acknowledged together', () => {
    expect(last(run(START, answer({ placeIds: ['station', 'food'] }))).lines[0]).toEqual({
      key: 'ackPlacesMixed',
      params: { name: '駅 + 食べ物', count: 70, started: 12, notStarted: 58 },
    });
  });

  test('a folder without cards is not taken: the coach says so and asks again', () => {
    const state = run(START, answer({ placeIds: ['empty'] }));
    expect(state.answers.placeIds).toBeUndefined();
    expect(last(state)).toMatchObject({
      lines: [{ key: 'ackPlacesEmpty', params: { name: '空' } }, { key: 'askPlaces' }],
      ask: { kind: 'question', slot: 'places' },
    });
  });

  test('a deadline of today, and a plan with only reviews, say so', () => {
    expect(last(run(START, STATION, answer({ deadline: TODAY }))).lines[0]).toEqual({
      key: 'ackDeadlineToday',
      params: { count: 18 },
    });
    expect(last(run(START, answer({ placeIds: ['old'] }), BY_DEC_20)).lines[0]).toEqual({
      key: 'ackDeadlineReviewOnly',
      params: { date: '2026-12-20', days: 16 },
    });
  });

  test('no limit gives the busiest day; overdue reviews are mentioned with the minutes', () => {
    overdue = 12;
    expect(last(run(START, STATION, BY_DEC_20, answer({ minutes: null }))).lines).toEqual([
      { key: 'ackNoLimit', params: { busiest: 5 } },
      { key: 'ackOverdue', params: { count: 12, minutes: 3 } },
      { key: 'askReminders' },
    ]);
  });

  test('reminder times are repeated back', () => {
    const state = run(
      START,
      STATION,
      BY_DEC_20,
      TEN_MIN,
      answer({ reminderTimes: ['07:30', '18:00'] }),
    );
    expect(last(state).lines[0]).toEqual({
      key: 'ackReminders',
      params: { times: ['07:30', '18:00'] },
    });
  });
});

describe('only what is missing is asked', () => {
  test('several answers in one message: each acknowledged, then the first still missing', () => {
    const state = run(
      START,
      answer(
        { placeIds: ['station'], deadline: '2026-12-20', minutes: 10 },
        '駅 by the 20th, 10 min',
      ),
    );
    expect(keys(state)).toEqual([
      'ackPlacesMixed',
      'ackPlacesDue',
      'ackDeadline',
      'ackMinutesFit',
      'askReminders',
    ]);
  });

  test('answering something not asked yet skips it later', () => {
    let state = run(START, answer({ placeIds: ['station'], reminderTimes: ['21:00'] }));
    expect(keys(state).at(-1)).toBe('askDeadline');
    state = run(
      START,
      answer({ placeIds: ['station'], reminderTimes: ['21:00'] }),
      BY_DEC_20,
      TEN_MIN,
    );
    expect(last(state).ask).toEqual({ kind: 'plan' });
  });

  test('nextQuestion: the slot being changed first, else the first unanswered, else the plan', () => {
    const all: CoachAnswers = {
      placeIds: ['s'],
      deadline: TODAY,
      minutes: null,
      reminderTimes: [],
      finalCheck: false,
    };
    expect(nextQuestion({ answers: { finalCheck: false }, editing: null })).toBe('places');
    expect(nextQuestion({ answers: { ...all, minutes: undefined }, editing: null })).toBe(
      'minutes',
    );
    expect(nextQuestion({ answers: all, editing: null })).toBe('plan');
    expect(nextQuestion({ answers: all, editing: 'deadline' })).toBe('deadline');
  });

  test('a value left undefined never erases an answer', () => {
    const state = run(START, STATION, answer({ placeIds: undefined, deadline: '2026-12-20' }));
    expect(state.answers.placeIds).toEqual(['station']);
  });
});

describe('a goal that does not fit', () => {
  // 3 min a day: the busiest day needs 5.
  const TIGHT = answer({ minutes: 3 });

  test('the coach explains and offers what would fit, before going on', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'ackMinutesTight', params: { minutes: 3, needed: 5 } }],
      ask: { kind: 'fix', minutes: 5, deadline: '2026-12-27' },
    });
  });

  test("fewer words are offered with the exact words, and the goal's word count", () => {
    const ask = currentAsk(run(START, STATION, BY_DEC_20, TIGHT));
    // 3 min: 1 new word a day for 16 days, plus the 12 started words.
    expect(ask).toMatchObject({ kind: 'fix', words: 30, fewer: { of: 30 } });
    expect(ask?.kind === 'fix' && ask.fewer?.words).toHaveLength(28);
  });

  test('taking fewer words: said with the numbers, the rest stay for later, and it goes on', () => {
    const words = Array.from({ length: 28 }, (_, i) => `w${i}`);
    const state = run(START, STATION, BY_DEC_20, TIGHT, answer({ words }));
    expect(state.answers.words).toEqual(words);
    expect(last(state).lines).toEqual([
      { key: 'ackFewerWords', params: { count: 28, minutes: 3, rest: 2 } },
      { key: 'askReminders' },
    ]);
  });

  test('new folders drop the chosen words; the same folders or other changes keep them', () => {
    const words = ['w0', 'w1'];
    const chosen = run(START, STATION, BY_DEC_20, TIGHT, answer({ words }));
    expect(coachStep(chosen, answer({ deadline: '2026-12-25' }), factsOf).answers.words).toEqual(
      words,
    );
    expect(coachStep(chosen, answer({ placeIds: ['station'] }), factsOf).answers.words).toEqual(
      words,
    );
    expect(
      coachStep(chosen, answer({ placeIds: ['food'] }), factsOf).answers.words,
    ).toBeUndefined();
    // Folders without cards are refused: the goal stays as it was, words included.
    expect(coachStep(chosen, answer({ placeIds: ['empty'] }), factsOf).answers.words).toEqual(
      words,
    );
  });

  test('no fewer-words option when even one new word a day would not fit', () => {
    const ask = currentAsk(run(START, STATION, BY_DEC_20, answer({ minutes: 1 })));
    expect(ask).toMatchObject({ kind: 'fix', fewer: null });
  });

  test('taking an alternative fits, and the conversation goes on', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT, answer({ minutes: 5 }));
    expect(keys(state)).toEqual(['ackMinutesFit', 'askReminders']);
  });

  test('keeping it anyway is allowed, and said', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT, { type: 'keepTight' });
    expect(keys(state)).toEqual(['tightAccepted', 'askReminders']);
    expect(last(state).lines[0].params).toEqual({ minutes: 3 });
  });

  test('a later change that affects the fit asks again; reminders do not', () => {
    const kept = run(
      START,
      STATION,
      BY_DEC_20,
      { type: 'answer', change: { minutes: 3 }, text: null },
      { type: 'keepTight' },
    );
    expect(currentAsk(coachStep(kept, NO_REMINDERS, factsOf))).toEqual({ kind: 'plan' });
    const later = coachStep(kept, answer({ deadline: '2026-12-15' }), factsOf);
    expect(currentAsk(later)).toMatchObject({ kind: 'fix' });
  });
});

describe('changing an earlier answer', () => {
  const complete = () => run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);

  test('tapping an answer asks that question again, and only that', () => {
    const state = coachStep(complete(), { type: 'edit', slot: 'deadline' }, factsOf);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'editDeadline' }],
      ask: { kind: 'question', slot: 'deadline' },
    });
  });

  test('the new answer updates the plan without starting over; other answers stay', () => {
    let state = coachStep(complete(), { type: 'edit', slot: 'deadline' }, factsOf);
    state = coachStep(state, answer({ deadline: '2026-12-11' }), factsOf); // 7 days: 3 a day, busiest 7
    expect(last(state).lines).toEqual([
      { key: 'ackDeadline', params: { date: '2026-12-11', days: 7, count: 3 } },
      { key: 'ackMinutesFit', params: { minutes: 10, busiest: 7 } }, // the fit, worked out again
      { key: 'planUpdated' },
    ]);
    expect(state.answers).toEqual({
      placeIds: ['station'],
      deadline: '2026-12-11',
      minutes: 10,
      reminderTimes: [],
      finalCheck: false,
    });
    expect(state.editing).toBeNull();
  });

  test('overdue reviews are not repeated when only the fit is rechecked', () => {
    overdue = 8;
    let state = coachStep(complete(), { type: 'edit', slot: 'deadline' }, factsOf);
    state = coachStep(state, answer({ deadline: '2026-12-11' }), factsOf);
    expect(keys(state)).not.toContain('ackOverdue');
  });

  test('a change that no longer fits leads to the alternatives', () => {
    let state = coachStep(complete(), { type: 'edit', slot: 'deadline' }, factsOf);
    state = coachStep(state, answer({ deadline: TODAY }), factsOf); // 18 today: busiest 37
    // 37 min needed: the next choice that fits, 45, is offered (as recommended when asking).
    expect(currentAsk(state)).toEqual({
      kind: 'fix',
      // 駅's 12 started words stay; 4 new words a day fit 10 min, for the 1 day left.
      fewer: { words: Array.from({ length: 16 }, (_, i) => `w${i}`), of: 30 },
      deadline: '2026-12-12',
      minutes: 45,
      words: 30,
    });
  });

  test('choosing the same value again ends the change', () => {
    let state = coachStep(complete(), { type: 'edit', slot: 'minutes' }, factsOf);
    state = coachStep(state, TEN_MIN, factsOf);
    expect(state.editing).toBeNull();
    expect(currentAsk(state)).toEqual({ kind: 'plan' });
  });

  test('changing mid-conversation goes back to the next missing question', () => {
    let state = run(START, STATION, BY_DEC_20, { type: 'edit', slot: 'places' });
    state = coachStep(state, answer({ placeIds: ['food'] }), factsOf);
    expect(keys(state)).toEqual(['ackPlacesNew', 'recommendMinutes', 'askMinutes']);
  });
});

describe('the end', () => {
  test('a message it could not read: it says so and asks the same thing again', () => {
    const state = run(START, STATION, { type: 'notUnderstood', text: 'hmm', reason: 'unclear' });
    expect(state.entries.at(-2)).toMatchObject({ from: 'learner', text: 'hmm', change: {} });
    expect(last(state)).toMatchObject({
      lines: [{ key: 'notUnderstood' }],
      ask: { kind: 'question', slot: 'deadline' },
    });
  });

  test('it says why typed text was not read: offline, busy, notifications off, folders', () => {
    const cases = [
      ['offline', 'notReadOffline'],
      ['busy', 'notReadBusy'],
      ['remindersOff', 'notReadRemindersOff'],
      ['folders', 'notReadFolders'],
    ] as const;
    for (const [reason, key] of cases) {
      const state = run(START, STATION, { type: 'notUnderstood', text: '来週', reason });
      expect(last(state)).toMatchObject({
        lines: [{ key }],
        ask: { kind: 'question', slot: 'deadline' },
      });
      expect(state.answers.deadline).toBeUndefined();
    }
  });

  test('text not read with the plan on screen keeps the plan open', () => {
    const state = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS, {
      type: 'notUnderstood',
      text: '?',
      reason: 'unclear',
    });
    expect(last(state).ask).toEqual({ kind: 'plan' });
  });

  test('the final check is a switch on the plan, not a question', () => {
    const before = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const after = coachStep(before, { type: 'finalCheck', on: true }, factsOf);
    expect(after.answers.finalCheck).toBe(true);
    expect(after.entries).toHaveLength(before.entries.length);
  });

  test("once confirmed: today's numbers and the way to the first session; the talk is over", () => {
    const state = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS, { type: 'confirmed' });
    expect(state.confirmed).toBe(true);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'confirmed', params: { count: 2, minutes: 5 } }],
      ask: { kind: 'start' },
    });
    expect(coachStep(state, answer({ minutes: 30 }), factsOf)).toBe(state);
    expect(coachStep(state, { type: 'edit', slot: 'deadline' }, factsOf)).toBe(state);
  });

  test('a plan with no new cards today is about reviews', () => {
    const state = run(START, answer({ placeIds: ['old'] }), BY_DEC_20, TEN_MIN, NO_REMINDERS, {
      type: 'confirmed',
    });
    expect(last(state).lines).toEqual([{ key: 'confirmedReviews', params: { minutes: 1 } }]);
  });
});

describe('gaps found by breaking the rules on purpose', () => {
  test('"no limit" is never called tight, whatever the engine says', () => {
    const tightEngine = (a: CoachAnswers) => {
      const facts = factsOf(a);
      return facts.plan
        ? { ...facts, plan: { ...facts.plan, fits: false, minutesNeeded: 9 } }
        : facts;
    };
    const state = [START, STATION, BY_DEC_20, answer({ minutes: null })].reduce(
      (s, e) => coachStep(s, e, tightEngine),
      initialCoachState(),
    );
    expect(currentAsk(state)).toEqual({ kind: 'question', slot: 'reminders' });
  });

  test('while changing one answer, another answer keeps the change open and asks again', () => {
    let state = coachStep(
      run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS),
      { type: 'edit', slot: 'deadline' },
      factsOf,
    );
    state = coachStep(state, answer({ minutes: 15 }), factsOf);
    expect(keys(state)).toEqual(['ackMinutesFit', 'editDeadline']);
    expect(currentAsk(state)).toEqual({ kind: 'question', slot: 'deadline' });
  });

  test('today\'s time is never "about 0 min"', () => {
    const zeroEngine = (a: CoachAnswers) => {
      const facts = factsOf(a);
      return facts.plan
        ? { ...facts, plan: { ...facts.plan, todayNew: 0, todayMinutes: 0 } }
        : facts;
    };
    const state = [
      START,
      STATION,
      BY_DEC_20,
      TEN_MIN,
      NO_REMINDERS,
      { type: 'confirmed' } as CoachEvent,
    ].reduce((s, e) => coachStep(s, e, zeroEngine), initialCoachState());
    expect(last(state).lines).toEqual([{ key: 'confirmedReviews', params: { minutes: 1 } }]);
  });
});

describe('recommending a daily time (before asking for minutes)', () => {
  test('the recommendation is the smallest choice that fits the busiest day', () => {
    // 18 new in 9 days: 2 a day, the busiest day 5 min → 5; in 3 days: 6 a day, 13 min → 15.
    const short = run(START, STATION, answer({ deadline: '2026-12-07' }));
    expect(last(short).lines).toContainEqual({
      key: 'recommendMinutes',
      params: { needed: 13, minutes: 15 },
    });
    expect(currentAsk(short)).toEqual({ kind: 'question', slot: 'minutes', recommended: 15 });
  });

  test('taking the recommendation fits: no alternatives needed', () => {
    const state = run(START, STATION, answer({ deadline: '2026-12-07' }), answer({ minutes: 15 }));
    expect(keys(state)).toEqual(['ackMinutesFit', 'askReminders']);
  });

  test('changing the minutes later recommends again, from the plan as it is now', () => {
    const complete = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const state = coachStep(complete, { type: 'edit', slot: 'minutes' }, factsOf);
    expect(keys(state)).toEqual(['recommendMinutes', 'editMinutes']);
    expect(currentAsk(state)).toMatchObject({ slot: 'minutes', recommended: 5 });
  });
});
