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
  OWN_PACE,
  type CoachAnswers,
  type CoachAsk,
  type CoachOption,
  type CoachChange,
  type CoachTopic,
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
/** Whether the engine offers journeys (it does whenever a goal doesn't fit). */
let journeys = true;
/** Minutes of reviews of started words on the busiest day (0: none), whatever the plan. */
let reviewLoad: number;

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
  if (placeFacts && answers.deadline === OWN_PACE) {
    // At my own pace (the engine's adaptive forecast): as many new words a day as fit the
    // minutes (minus the 1 min overhead); no estimate when none fit. Needs a daily time.
    if (typeof answers.minutes === 'number') {
      const perDay = Math.max(0, Math.floor((answers.minutes - 1 - reviewLoad) / 2));
      const days = perDay > 0 ? Math.ceil(placeFacts.notStarted / perDay) : 365;
      plan = {
        days,
        dailyNew: perDay,
        busiestMinutes: Math.min(answers.minutes, perDay * 2 + 1 + reviewLoad),
        overdueReviews: overdue,
        overdueMinutes: Math.ceil(overdue / 4),
        fits: true,
        minutesNeeded: null,
        todayNew: Math.min(perDay, placeFacts.notStarted),
        todayMinutes: Math.min(answers.minutes, perDay * 2 + 1 + reviewLoad),
        words: placeFacts.total,
        journey: null,
        reviewsFill: false,
        ownPace: { finishOn: perDay > 0 ? addDays(TODAY, days - 1) : null },
      };
    }
  } else if (placeFacts && answers.deadline) {
    const daysTo = (day: string) => (Date.parse(day) - Date.parse(TODAY)) / 86_400_000 + 1;
    // A chosen journey is planned to its finish; it keeps the minutes by design (adaptive).
    const days = daysTo(answers.journey?.finishOn ?? answers.deadline);
    const dailyNew = Math.ceil(placeFacts.notStarted / days);
    const busiest = dailyNew * 2 + 1 + reviewLoad;
    const fits = answers.journey != null || answers.minutes == null || busiest <= answers.minutes;
    plan = {
      days,
      dailyNew,
      busiestMinutes: busiest,
      overdueReviews: overdue,
      overdueMinutes: Math.ceil(overdue / 4),
      fits,
      minutesNeeded: fits ? null : busiest,
      todayNew: dailyNew,
      todayMinutes: busiest,
      words: placeFacts.total,
      journey: null,
      reviewsFill: !fits && answers.minutes != null && reviewLoad + 1 > answers.minutes,
      ownPace: null,
    };
    // A journey (offered whenever it does not fit, as the engine does): as many new words a
    // day as fit the minutes (minus the 1 min overhead), to the end; step 1 = started words +
    // those by the deadline. No new word fits: reviews first, no date yet.
    const perDay = Math.max(0, Math.floor(((answers.minutes ?? 0) - 1 - reviewLoad) / 2));
    if (!fits && plan.minutesNeeded !== null && journeys) {
      const started = placeFacts.total - placeFacts.notStarted;
      plan.journey = {
        words: Array.from({ length: placeFacts.total }, (_, i) => `w${i}`),
        finishOn: perDay > 0 ? addDays(TODAY, Math.ceil(placeFacts.notStarted / perDay) - 1) : null,
        milestoneWords:
          started + Math.min(placeFacts.notStarted, perDay * daysTo(answers.deadline)),
      };
    }
  }
  const facts: CoachFacts = { library, places: placeFacts, plan };
  // As the engine: without a deadline, the first of 1 week, 2 weeks, 1 month that fits the
  // minutes, else the earliest day within a year that does, else null.
  if (
    placeFacts &&
    placeFacts.total > 0 &&
    !answers.deadline &&
    typeof answers.minutes === 'number'
  ) {
    const fitsIn = (days: number) =>
      Math.ceil(placeFacts.notStarted / days) * 2 + 1 + reviewLoad <= answers.minutes!;
    const days =
      [7, 14, 30].find(fitsIn) ?? Array.from({ length: 335 }, (_, i) => 31 + i).find(fitsIn);
    facts.suggestedDeadline = days ? addDays(TODAY, days - 1) : null;
  }
  return facts;
}

beforeEach(() => {
  places = {
    station: { name: '駅', total: 30, notStarted: 18, dueToday: 4 },
    food: { name: '食べ物', total: 40, notStarted: 40, dueToday: 0 },
    old: { name: '復習', total: 12, notStarted: 0, dueToday: 0 },
    empty: { name: '空', total: 0, notStarted: 0, dueToday: 0 },
  };
  library = { total: 82, established: 9, dueToday: 4, retention: 90 };
  overdue = 0;
  reviewLoad = 0;
  journeys = true;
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
    library = { total: 82, established: 9, dueToday: 0, retention: 90 };
    expect(keys(run(START))).toEqual(['greet', 'askPlaces']);
  });

  test('an empty library: it asks for cards first instead of a plan', () => {
    library = { total: 0, established: 0, dueToday: 0, retention: 90 };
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

  test('a bit tight (up to 1.5×): explained, with what would fit, before going on', () => {
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }));
    expect(last(state)).toMatchObject({
      lines: [{ key: 'ackMinutesTight', params: { minutes: 4, needed: 5 } }, { key: 'fixOffer' }],
      // 駅: 12 started, 18 new; 1 new word a day fits 4 min: 28 by Dec 20, all by Dec 22.
      ask: {
        kind: 'fix',
        journey: { finishOn: '2026-12-22', milestoneWords: 28 },
        minutes: 5,
        words: 30,
        severe: false,
      },
    });
  });

  test('severely unrealistic (over 1.5×): said plainly with how many times, the same choices', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT); // needs 5 of 3 min: 1.7×
    expect(last(state)).toMatchObject({
      lines: [
        { key: 'ackMinutesSevere', params: { minutes: 3, needed: 5, times: 1.7 } },
        { key: 'fixOffer' },
      ],
      ask: { kind: 'fix', journey: { finishOn: '2026-12-22' }, minutes: 5, severe: true },
    });
  });

  test('above an hour, more time is never offered; the journey still is', () => {
    places.station.notStarted = 1000;
    places.station.total = 1012;
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 45 }));
    expect(currentAsk(state)).toMatchObject({ kind: 'fix', minutes: null, severe: true });
    expect(currentAsk(state)).toHaveProperty('journey.finishOn');
  });

  test('when reviews alone fill the time: the journey is still offered, with no date yet', () => {
    reviewLoad = 8; // 8 min of reviews already, at 5 min a day
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 5 }));
    expect(last(state).lines.map((l) => l.key)).toEqual(['ackMinutesSevere', 'fixOffer']);
    expect(currentAsk(state)).toMatchObject({
      kind: 'fix',
      journey: { finishOn: null, milestoneWords: 12 },
      minutes: 15,
    });
  });

  test('taking a journey with no date: reviews first, said without an estimate', () => {
    reviewLoad = 8;
    const full = run(START, STATION, BY_DEC_20, answer({ minutes: 5 }));
    const state = coachStep(full, answer({ journey: journeyOf(full) }), factsOf);
    expect(last(state).lines).toEqual([
      {
        key: 'ackJourneyOpen',
        params: { count: 30, minutes: 5, milestone: 12, date: '2026-12-20' },
      },
      { key: 'askReminders' },
    ]);
  });

  // If the engine offered no journey (it always does when words don't fit; the coach
  // still says why and offers only what was checked).
  test('without a journey, when reviews fill the time: said; only more time (which the engine checked)', () => {
    journeys = false;
    reviewLoad = 8; // 8 min of reviews already, at 5 min a day
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 5 }));
    expect(last(state).lines).toEqual([
      expect.objectContaining({ key: 'ackMinutesSevere' }),
      { key: 'noFitReviews', params: { minutes: 5 } },
      { key: 'fixOffer' },
    ]);
    expect(currentAsk(state)).toMatchObject({
      kind: 'fix',
      journey: null,
      minutes: 15, // the busiest day with 8 min of reviews still fits 15
      severe: true,
    });
  });

  test('without a journey for other reasons: said as "even over a year", with more time if it fits', () => {
    journeys = false;
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 2 })); // no new word fits 2 min
    expect(last(state).lines).toEqual([
      expect.objectContaining({ key: 'ackMinutesSevere' }),
      { key: 'noFitYear', params: { minutes: 2 } },
      { key: 'fixOffer' },
    ]);
    expect(currentAsk(state)).toMatchObject({ kind: 'fix', journey: null, minutes: 5 });
  });

  // Changed (C12, 2026-12-07): "At my own pace" always fits the time (new words wait for
  // room), so it is offered even when no journey or longer time would fit.
  test('no journey or longer time fits: at my own pace is still offered', () => {
    journeys = false;
    reviewLoad = 70; // reviews alone need over an hour
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 30 }));
    expect(last(state).lines.map((l) => l.key)).toEqual([
      'ackMinutesSevere',
      'noFitReviews',
      'fixOffer',
    ]);
    expect(currentAsk(state)).toMatchObject({ kind: 'fix', journey: null, minutes: null });
  });

  test('nothing goes on until the learner decides: no plan while it does not fit', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT, NO_REMINDERS);
    expect(currentAsk(state)).toMatchObject({ kind: 'fix' });
    expect(state.entries.some((e) => e.from === 'coach' && e.ask?.kind === 'plan')).toBe(false);
  });

  const journeyOf = (state: CoachState) => {
    const ask = currentAsk(state);
    if (ask?.kind !== 'fix' || !ask.journey) throw new Error('no journey offered');
    return ask.journey;
  };

  test('taking the journey: every word kept, said with both steps, and it goes on', () => {
    const tight = run(START, STATION, BY_DEC_20, TIGHT);
    const journey = journeyOf(tight);
    const state = coachStep(tight, answer({ journey }), factsOf);
    expect(state.answers).toMatchObject({ deadline: '2026-12-20', minutes: 3, journey });
    expect(journey.words).toHaveLength(30);
    expect(last(state).lines).toEqual([
      {
        key: 'ackJourney',
        params: { count: 30, minutes: 3, milestone: 28, date: '2026-12-20', finish: '2026-12-22' },
      },
      { key: 'askReminders' },
    ]);
  });

  test('a journey has no last day: a final check turned on before is turned off', () => {
    const tight = coachStep(
      run(START, STATION, BY_DEC_20, TIGHT),
      { type: 'finalCheck', on: true },
      factsOf,
    );
    expect(tight.answers.finalCheck).toBe(true);
    const state = coachStep(tight, answer({ journey: journeyOf(tight) }), factsOf);
    expect(state.answers.finalCheck).toBe(false);
  });

  test('a new deadline, minutes or folders need a new plan: the journey is dropped', () => {
    const tight = run(START, STATION, BY_DEC_20, TIGHT);
    const chosen = coachStep(tight, answer({ journey: journeyOf(tight) }), factsOf);
    for (const change of [{ deadline: '2026-12-25' }, { minutes: 10 }, { placeIds: ['food'] }]) {
      expect(coachStep(chosen, answer(change), factsOf).answers.journey).toBeUndefined();
    }
  });

  test('reminders, the same answer again, or refused folders keep the journey', () => {
    const tight = run(START, STATION, BY_DEC_20, TIGHT);
    const journey = journeyOf(tight);
    const chosen = coachStep(tight, answer({ journey }), factsOf);
    for (const change of [
      { reminderTimes: ['07:30'] },
      { deadline: '2026-12-20' },
      { placeIds: ['station'] },
      { placeIds: ['empty'] }, // without cards: refused, the goal stays as it was
    ]) {
      expect(coachStep(chosen, answer(change), factsOf).answers.journey).toEqual(journey);
    }
  });

  test('a later change that no longer fits offers a new journey', () => {
    const tight = run(START, STATION, BY_DEC_20, TIGHT);
    const chosen = coachStep(tight, answer({ journey: journeyOf(tight) }), factsOf);
    const sooner = coachStep(chosen, answer({ deadline: '2026-12-10' }), factsOf);
    expect(currentAsk(sooner)).toMatchObject({
      kind: 'fix',
      journey: { finishOn: '2026-12-22', milestoneWords: 18 },
    });
  });

  test('even when not one new word a day fits, a journey is offered (reviews first, no date)', () => {
    const ask = currentAsk(run(START, STATION, BY_DEC_20, answer({ minutes: 1 })));
    expect(ask).toMatchObject({ kind: 'fix', journey: { finishOn: null } });
  });

  test('taking an alternative fits, and the conversation goes on', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT, answer({ minutes: 5 }));
    expect(keys(state)).toEqual(['ackMinutesFit', 'askReminders']);
  });

  test('keeping a bit-tight plan anyway is allowed, and said', () => {
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }), { type: 'keepTight' });
    expect(keys(state)).toEqual(['tightAccepted', 'askReminders']);
    expect(last(state).lines[0].params).toEqual({ minutes: 4 });
  });

  test('keeping a severely unrealistic plan is allowed, said honestly', () => {
    const state = run(START, STATION, BY_DEC_20, TIGHT, { type: 'keepTight' });
    expect(keys(state)).toEqual(['tightAcceptedSevere', 'askReminders']);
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
      // 駅's 12 started words; 4 new words a day fit 10 min: 16 today, all 18 new by Dec 9.
      journey: {
        words: Array.from({ length: 30 }, (_, i) => `w${i}`),
        finishOn: '2026-12-09',
        milestoneWords: 16,
      },
      minutes: 45,
      words: 30,
      severe: true, // needs 37 of 10 min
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

describe('going back and starting over (C11)', () => {
  const BACK: CoachEvent = { type: 'back', text: null };
  const ask = (state: CoachState) => last(state).ask;

  test('back from a question reopens the one before; every answer is kept', () => {
    const before = run(START, STATION, BY_DEC_20); // asking minutes
    const state = coachStep(before, BACK, factsOf);
    expect(ask(state)).toEqual({ kind: 'question', slot: 'deadline' });
    expect(keys(state)).toEqual(['editDeadline']);
    expect(state.editing).toBe('deadline');
    expect(state.answers).toEqual(before.answers);
  });

  test('back twice goes back twice', () => {
    const state = run(START, STATION, BY_DEC_20, BACK, BACK);
    expect(ask(state)).toEqual({ kind: 'question', slot: 'places' });
  });

  test('on the first question there is nowhere to go back: nothing changes', () => {
    const first = run(START);
    expect(coachStep(first, BACK, factsOf)).toBe(first);
    const backAtFirst = run(START, STATION, BY_DEC_20, BACK, BACK);
    expect(coachStep(backAtFirst, BACK, factsOf)).toBe(backAtFirst);
  });

  test('back from the plan reopens the reminders; the plan returns once answered', () => {
    const full = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    expect(ask(full)).toEqual({ kind: 'plan' });
    const back = coachStep(full, BACK, factsOf);
    expect(ask(back)).toEqual({ kind: 'question', slot: 'reminders' });
    const again = coachStep(back, NO_REMINDERS, factsOf); // the same answer
    expect(ask(again)).toEqual({ kind: 'plan' });
    expect(again.answers).toEqual(full.answers);
  });

  test('back from a goal that does not fit reopens the minutes', () => {
    const tight = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }));
    expect(ask(tight)?.kind).toBe('fix');
    expect(ask(coachStep(tight, BACK, factsOf))).toMatchObject({
      kind: 'question',
      slot: 'minutes',
    });
  });

  test('going back to the deadline and changing it: the minutes recommendation is worked out again', () => {
    const atMinutes = run(START, STATION, BY_DEC_20);
    const changed = run(START, STATION, BY_DEC_20, BACK, answer({ deadline: '2026-12-10' }));
    // 18 new words in 6 days instead of 16: more a day, so a higher recommendation.
    expect(ask(changed)).toMatchObject({ kind: 'question', slot: 'minutes' });
    const before = (ask(atMinutes) as { recommended: number }).recommended;
    const after = (ask(changed) as { recommended: number }).recommended;
    expect(after).toBeGreaterThan(before);
    expect(changed.answers).toMatchObject({ placeIds: ['station'], deadline: '2026-12-10' });
  });

  test('typed "back" is shown as the learner said it', () => {
    const state = run(START, STATION, { type: 'back', text: '戻って' });
    expect(state.entries.at(-2)).toMatchObject({ from: 'learner', text: '戻って', change: {} });
  });

  test('start over is asked first; "keep going" returns to what was asked, answers kept', () => {
    const before = run(START, STATION, BY_DEC_20);
    const asked = coachStep(before, { type: 'restartAsk', text: null }, factsOf);
    expect(keys(asked)).toEqual(['restartConfirm']);
    expect(ask(asked)).toEqual({ kind: 'restart', resume: ask(before) });
    expect(asked.answers).toEqual(before.answers);
    const kept = coachStep(asked, { type: 'restartCancel' }, factsOf);
    expect(keys(kept)).toEqual(['restartCancelled']);
    expect(ask(kept)).toEqual(ask(before));
    expect(kept.answers).toEqual(before.answers);
  });

  test('start over, confirmed: a fresh conversation, nothing kept', () => {
    const state = run(
      START,
      STATION,
      BY_DEC_20,
      TEN_MIN,
      NO_REMINDERS,
      { type: 'restartAsk', text: null },
      { type: 'restart' },
    );
    expect(state).toEqual(run(START));
  });

  test('"restart" without the question first, or asked twice: nothing happens', () => {
    const before = run(START, STATION);
    expect(coachStep(before, { type: 'restart' }, factsOf)).toBe(before);
    expect(coachStep(before, { type: 'restartCancel' }, factsOf)).toBe(before);
    const asked = coachStep(before, { type: 'restartAsk', text: null }, factsOf);
    expect(coachStep(asked, { type: 'restartAsk', text: null }, factsOf)).toBe(asked);
    expect(coachStep(asked, BACK, factsOf)).toBe(asked);
  });

  test('after the plan is saved, there is no going back or starting over', () => {
    const saved = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS, { type: 'confirmed' });
    expect(coachStep(saved, BACK, factsOf)).toBe(saved);
    expect(coachStep(saved, { type: 'restartAsk', text: null }, factsOf)).toBe(saved);
  });
});

describe('recommendations on request (C11)', () => {
  const HELP = (text: string | null = null): CoachEvent => ({ type: 'recommend', text });
  const ask = (state: CoachState) => last(state).ask;
  const NO_LIMIT = answer({ minutes: null });

  test('deadline unknown: the minutes are asked first (nothing to recommend from yet)', () => {
    const before = run(START, STATION);
    const state = coachStep(before, HELP(), factsOf);
    expect(keys(state)).toEqual(['recommendDeadlineLater', 'askMinutes']);
    expect(ask(state)).toEqual({ kind: 'question', slot: 'minutes' }); // no minutes invented
    expect(state.answers).toEqual(before.answers);
  });

  test('then a deadline that fits the minutes is recommended, marked, not chosen', () => {
    // 駅: 18 new words. 10 min a day: a week fits (3 a day, 7 min).
    const state = run(START, STATION, HELP(), TEN_MIN);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'recommendDeadline', params: { minutes: 10, date: '2026-12-11' } }],
      ask: { kind: 'question', slot: 'deadline', suggested: '2026-12-11' },
    });
    expect(state.answers.deadline).toBeUndefined();
  });

  test('taking the recommended deadline goes on as usual: acknowledged, then reminders', () => {
    const state = run(START, STATION, HELP(), TEN_MIN, answer({ deadline: '2026-12-11' }));
    expect(keys(state)).toEqual(['ackDeadline', 'ackMinutesFit', 'askReminders']);
    expect(state.answers).toMatchObject({ deadline: '2026-12-11', minutes: 10 });
  });

  test('another day can still be chosen; one that does not fit gets the usual choices', () => {
    const state = run(
      START,
      STATION,
      HELP(),
      answer({ minutes: 4 }),
      answer({ deadline: today0() }),
    );
    expect(ask(state)?.kind).toBe('fix');
  });

  test('beyond a month: the earliest day that fits', () => {
    // 4 min a day: 1 a day (3 min) fits; 2 a day (5 min) does not: 18 days → the 30-day choice.
    expect(ask(run(START, STATION, HELP(), answer({ minutes: 4 })))).toMatchObject({
      suggested: addDays(TODAY, 29),
    });
    places.station.notStarted = 40; // 2 a day for 30 days does not fit 4 min; 1 a day from day 31
    expect(ask(run(START, STATION, HELP(), answer({ minutes: 4 })))).toMatchObject({
      suggested: addDays(TODAY, 39),
    });
  });

  // Changed (C12, 2026-12-07): with no day, "At my own pace" is recommended (it keeps the time).
  test('no day fits within a year: said honestly, no day suggested; own pace recommended', () => {
    const state = run(START, STATION, HELP(), answer({ minutes: 2 })); // 1 word a day needs 3
    expect(last(state)).toMatchObject({
      lines: [{ key: 'recommendOwnPace', params: { minutes: 2 } }],
      ask: { kind: 'question', slot: 'deadline', suggested: OWN_PACE },
    });
    expect(state.answers.deadline).toBeUndefined(); // recommended, not chosen
  });

  test('no daily limit: any date works; none is suggested', () => {
    const state = run(START, STATION, HELP(), NO_LIMIT);
    expect(keys(state)).toEqual(['recommendDeadlineNoLimit', 'askDeadline']);
    expect((ask(state) as { suggested?: string }).suggested).toBeUndefined();
  });

  test('changing the deadline with the minutes known: recommended right away, answers kept', () => {
    const full = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const editing = coachStep(full, { type: 'edit', slot: 'deadline' }, factsOf);
    const state = coachStep(editing, HELP('おまかせ'), factsOf);
    expect(ask(state)).toMatchObject({ slot: 'deadline', suggested: '2026-12-11' });
    expect(state.answers).toEqual(full.answers);
    expect(state.entries.at(-2)).toMatchObject({ from: 'learner', text: 'おまかせ' });
  });

  test('minutes, with a deadline: the time the plan needs, again (nothing chosen)', () => {
    const before = run(START, STATION, BY_DEC_20);
    const state = coachStep(before, HELP(), factsOf);
    expect(last(state)).toMatchObject({
      lines: [
        { key: 'recommendMinutes', params: { needed: 5, minutes: 5 } },
        { key: 'askMinutes' },
      ],
      ask: { kind: 'question', slot: 'minutes', recommended: 5 },
    });
    expect(state.answers).toEqual(before.answers);
  });

  test('minutes, without a deadline either: says what it needs; no number invented', () => {
    const state = run(START, STATION, HELP(), HELP());
    expect(keys(state)).toEqual(['recommendMinutesUnknown']);
    expect(ask(state)).toEqual({ kind: 'question', slot: 'minutes' });
  });

  test('reminders: a short hint, the same choices', () => {
    const before = run(START, STATION, BY_DEC_20, TEN_MIN);
    const state = coachStep(before, HELP(), factsOf);
    expect(keys(state)).toEqual(['recommendReminders']);
    expect(ask(state)).toEqual(ask(before));
  });

  test('the plan that fits: start it as it is', () => {
    const full = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const state = coachStep(full, HELP(), factsOf);
    expect(keys(state)).toEqual(['recommendPlan']);
    expect(ask(state)).toEqual({ kind: 'plan' });
  });

  test('a goal that does not fit: the first option, said; still to be chosen', () => {
    const tight = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }));
    expect(keys(coachStep(tight, HELP(), factsOf))).toEqual(['recommendFixJourney']);
    journeys = false;
    const noJourney = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }));
    expect(keys(coachStep(noJourney, HELP(), factsOf))).toEqual(['recommendFixMinutes']);
  });

  test('a plan kept although it does not fit: the choices that fit come again', () => {
    const kept = run(
      START,
      STATION,
      BY_DEC_20,
      answer({ minutes: 4 }),
      { type: 'keepTight' },
      NO_REMINDERS,
    );
    expect(ask(kept)).toEqual({ kind: 'plan' });
    const state = coachStep(kept, HELP(), factsOf);
    expect(ask(state)?.kind).toBe('fix');
    expect(state.answers).toEqual(kept.answers);
  });

  test('nothing to recommend on the folders (tap-only) or on "Start over?"', () => {
    const first = run(START);
    expect(coachStep(first, HELP(), factsOf)).toBe(first);
    const asked = run(START, STATION, { type: 'restartAsk', text: null });
    expect(coachStep(asked, HELP(), factsOf)).toBe(asked);
  });

  test('nextQuestion: with the deadline later, the minutes come before it', () => {
    expect(
      nextQuestion({
        answers: { finalCheck: false, placeIds: ['station'] },
        editing: null,
        deadlineLater: true,
      }),
    ).toBe('minutes');
    expect(
      nextQuestion({
        answers: { finalCheck: false, placeIds: ['station'], minutes: 10 },
        editing: null,
        deadlineLater: true,
      }),
    ).toBe('deadline');
  });
});

/** Today as a deadline: 18 new words in one day never fit 4 min. */
const today0 = () => TODAY;

describe('questions and what-ifs (C11)', () => {
  const ASK = (topic: CoachTopic, text: string | null = 'q?'): CoachEvent => ({
    type: 'question',
    topic,
    text,
  });
  const WHAT_IF = (change: CoachChange, clarify = false): CoachEvent => ({
    type: 'whatIf',
    change,
    text: 'what if?',
    clarify,
  });
  const ask = (state: CoachState) => last(state).ask;
  const AT_MINUTES = () => run(START, STATION, BY_DEC_20);
  const FULL = () => run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);

  test('a question is answered, then the open question is asked again; answers kept', () => {
    const before = AT_MINUTES();
    const state = coachStep(before, ASK('workload', '1日どのくらい？'), factsOf);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'topicWorkload', params: { count: 2, busiest: 5 } }, { key: 'askMinutes' }],
      ask: ask(before),
    });
    expect(state.entries.at(-2)).toMatchObject({ from: 'learner', text: '1日どのくらい？' });
    expect(state.answers).toEqual(before.answers);
  });

  test('with the plan on screen: answered, and the plan stays (no question repeated)', () => {
    const state = coachStep(FULL(), ASK('missedDays'), factsOf);
    expect(keys(state)).toEqual(['topicMissedDays']);
    expect(ask(state)).toEqual({ kind: 'plan' });
  });

  test("FSRS: the learner's own memory target", () => {
    library.retention = 85;
    expect(last(coachStep(FULL(), ASK('fsrs'), factsOf)).lines[0]).toEqual({
      key: 'topicFsrs',
      params: { retention: 85 },
    });
  });

  test("memory established: the app's criteria and the library's count", () => {
    expect(last(coachStep(FULL(), ASK('established'), factsOf)).lines[0]).toEqual({
      key: 'topicEstablished',
      params: { days: 21, recall: 85, established: 9, total: 82 },
    });
  });

  test('workload before a deadline: no number, says what it needs', () => {
    const state = run(START, STATION, { type: 'recommend', text: null }, ASK('workload'));
    expect(keys(state)).toEqual(['topicWorkloadUnknown', 'askMinutes']);
  });

  test('when it finishes: the deadline; a plan that does not fit is said honestly', () => {
    expect(last(coachStep(FULL(), ASK('finish'), factsOf)).lines[0]).toEqual({
      key: 'topicFinish',
      params: { date: '2026-12-20' },
    });
    const kept = run(
      START,
      STATION,
      BY_DEC_20,
      answer({ minutes: 4 }),
      { type: 'keepTight' },
      NO_REMINDERS,
    );
    expect(last(coachStep(kept, ASK('finish'), factsOf)).lines[0]).toEqual({
      key: 'topicFinishTight',
      params: { minutes: 4, date: '2026-12-20' },
    });
  });

  test('when it finishes, a journey: its estimate (or none yet)', () => {
    const tight = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }));
    const fix = ask(tight) as Extract<CoachAsk, { kind: 'fix' }>;
    const journey = coachStep(tight, answer({ journey: fix.journey! }), factsOf);
    expect(last(coachStep(journey, ASK('finish'), factsOf)).lines[0]).toEqual({
      key: 'topicFinishJourney',
      params: { minutes: 4, finish: fix.journey!.finishOn },
    });
    expect(keys(coachStep(journey, ASK('missedDays'), factsOf))[0]).toBe('topicMissedDaysJourney');
  });

  test('when it finishes, without a deadline: the suggestion for the minutes, or what it needs', () => {
    const minutesFirst = run(START, STATION, { type: 'recommend', text: null });
    expect(keys(coachStep(minutesFirst, ASK('finish'), factsOf))).toEqual([
      'topicFinishUnknown',
      'askMinutes',
    ]);
    const withMinutes = run(START, STATION, { type: 'recommend', text: null }, TEN_MIN);
    expect(last(coachStep(withMinutes, ASK('finish'), factsOf)).lines[0]).toEqual({
      key: 'topicFinishSuggested',
      params: { minutes: 10, date: '2026-12-11' },
    });
  });

  test('an unsupported question: said politely, then back to the question', () => {
    expect(keys(coachStep(AT_MINUTES(), ASK('other'), factsOf))).toEqual([
      'topicOther',
      'askMinutes',
    ]);
  });

  test('no questions on the folders, after saving or on "Start over?"', () => {
    const first = run(START);
    expect(coachStep(first, ASK('fsrs'), factsOf)).toBe(first);
    const asked = run(START, STATION, { type: 'restartAsk', text: null });
    expect(coachStep(asked, ASK('fsrs'), factsOf)).toBe(asked);
    const saved = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS, { type: 'confirmed' });
    expect(coachStep(saved, ASK('fsrs'), factsOf)).toBe(saved);
  });

  test('"Is 4 minutes enough?": previewed with the engine, nothing changed, a tap to change', () => {
    const before = FULL();
    const state = coachStep(before, WHAT_IF({ minutes: 4 }), factsOf);
    expect(last(state)).toMatchObject({
      lines: [{ key: 'whatIfTight', params: { minutes: 4, busiest: 5 } }, { key: 'whatIfAsk' }],
      ask: { kind: 'whatIf', change: { minutes: 4 }, resume: { kind: 'plan' } },
    });
    expect(state.answers).toEqual(before.answers);
    expect(state.tightAccepted).toBe(before.tightAccepted);
  });

  test('a minutes value that fits; no limit', () => {
    expect(keys(coachStep(AT_MINUTES(), WHAT_IF({ minutes: 15 }), factsOf))).toEqual([
      'whatIfFits',
      'whatIfAsk',
    ]);
    expect(last(coachStep(AT_MINUTES(), WHAT_IF({ minutes: null }), factsOf)).lines[0]).toEqual({
      key: 'whatIfNoLimit',
      params: { busiest: 5 },
    });
  });

  test('a deadline: the new daily share and busiest day, and whether it fits the minutes', () => {
    // 7 days: 3 new a day, busiest 7 min; 10 min fits.
    const state = coachStep(FULL(), WHAT_IF({ deadline: '2026-12-11' }), factsOf);
    expect(last(state).lines).toEqual([
      { key: 'whatIfDeadline', params: { date: '2026-12-11', count: 3, busiest: 7 } },
      { key: 'whatIfFits', params: { minutes: 10, busiest: 7 } },
      { key: 'whatIfAsk' },
    ]);
  });

  test('minutes without a deadline: the deadline they would allow; with nothing to go on, says so', () => {
    const noDeadline = run(START, STATION);
    expect(last(coachStep(noDeadline, WHAT_IF({ minutes: 10 }), factsOf)).lines).toEqual([
      { key: 'topicFinishSuggested', params: { minutes: 10, date: '2026-12-11' } },
      { key: 'whatIfAsk' },
    ]);
    expect(keys(coachStep(noDeadline, WHAT_IF({ minutes: null }), factsOf))).toEqual([
      'whatIfUnknown',
      'whatIfAsk',
    ]);
  });

  test('"Change it": the previewed change is an ordinary answer (acknowledged, plan updated)', () => {
    const asked = coachStep(FULL(), WHAT_IF({ minutes: 15 }), factsOf);
    const change = (ask(asked) as Extract<CoachAsk, { kind: 'whatIf' }>).change;
    const state = coachStep(asked, answer(change), factsOf);
    expect(state.answers.minutes).toBe(15);
    expect(keys(state)).toEqual(['ackMinutesFit', 'planUpdated']);
  });

  test('"Keep as is": nothing changes, the open question again', () => {
    const before = AT_MINUTES();
    const asked = coachStep(before, WHAT_IF({ minutes: 15 }), factsOf);
    const state = coachStep(asked, { type: 'whatIfKeep' }, factsOf);
    expect(keys(state)).toEqual(['whatIfKept', 'askMinutes']);
    expect(ask(state)).toEqual(ask(before));
    expect(state.answers).toEqual(before.answers);
    expect(coachStep(state, { type: 'whatIfKeep' }, factsOf)).toBe(state); // once only
  });

  test('the value the learner already has: the numbers, nothing to accept', () => {
    const state = coachStep(FULL(), WHAT_IF({ minutes: 10 }), factsOf);
    expect(keys(state)).toEqual(['whatIfFits', 'whatIfSame']);
    expect(ask(state)).toEqual({ kind: 'plan' });
  });

  test('only the new parts are offered; folders and journeys never come from typing', () => {
    const state = coachStep(
      FULL(),
      WHAT_IF({ minutes: 10, deadline: '2026-12-11', placeIds: ['food'] } as CoachChange),
      factsOf,
    );
    expect(ask(state)).toMatchObject({ kind: 'whatIf', change: { deadline: '2026-12-11' } });
    expect((ask(state) as { change: CoachChange }).change).toEqual({ deadline: '2026-12-11' });
  });

  test('ambiguous: a short check first, then the same preview and choice', () => {
    expect(keys(coachStep(FULL(), WHAT_IF({ minutes: 15 }, true), factsOf))).toEqual([
      'whatIfClarify',
      'whatIfFits',
      'whatIfAsk',
    ]);
  });

  test('reminders: what it would be, to accept', () => {
    const state = coachStep(FULL(), WHAT_IF({ reminderTimes: ['07:30'] }), factsOf);
    expect(last(state).lines[0]).toEqual({ key: 'whatIfReminders', params: { times: ['07:30'] } });
    expect(ask(state)).toMatchObject({ kind: 'whatIf', change: { reminderTimes: ['07:30'] } });
  });

  test('a question or "back" during a what-if: works on what it interrupted', () => {
    const asked = coachStep(AT_MINUTES(), WHAT_IF({ minutes: 15 }), factsOf);
    const answered = coachStep(asked, ASK('fsrs'), factsOf);
    expect(keys(answered)).toEqual(['topicFsrs', 'askMinutes']);
    expect(ask(answered)?.kind).toBe('whatIf'); // the choice is still open
    const back = coachStep(asked, { type: 'back', text: null }, factsOf);
    expect(ask(back)).toMatchObject({ kind: 'question', slot: 'deadline' });
    expect(back.answers).toEqual(asked.answers);
  });
});

// C12: "At my own pace" is an answer to "by when": no deadline, paced by the daily time (so
// it needs one), with the engine's estimate of when every word is first studied.
describe('"At my own pace" (C12)', () => {
  const OWN = answer({ deadline: OWN_PACE });
  const ask = (state: CoachState) => last(state).ask;
  // Station: 18 words not started. At 10 min: 4 new words a day → every word in 5 days.
  const FINISH_AT_10 = '2026-12-09';

  test('chosen before the time: acknowledged, then the daily time is asked (no deadline)', () => {
    const state = run(START, STATION, OWN);
    expect(state.answers.deadline).toBe(OWN_PACE);
    expect(keys(state)).toEqual(['ackOwnPace', 'askMinutes']);
    expect(ask(state)).toEqual({ kind: 'question', slot: 'minutes' });
  });

  test("with a daily time: today's new words and the estimate, then reminders; always fits", () => {
    const state = run(START, STATION, OWN, TEN_MIN);
    expect(last(state).lines[0]).toEqual({
      key: 'ackOwnPaceMinutes',
      params: { minutes: 10, count: 4, finish: FINISH_AT_10 },
    });
    expect(ask(state)).toMatchObject({ kind: 'question', slot: 'reminders' });
    expect(run(START, STATION, OWN, TEN_MIN, NO_REMINDERS).entries.at(-1)).toMatchObject({
      ask: { kind: 'plan' },
    });
  });

  test('no estimate when reviews fill the time: said so, no date, still no "does not fit"', () => {
    reviewLoad = 9; // 10 min: reviews take 9, the overhead 1: no new word fits
    const state = run(START, STATION, OWN, TEN_MIN);
    expect(last(state).lines[0]).toEqual({ key: 'ackOwnPaceOpen', params: { minutes: 10 } });
    expect(JSON.stringify(last(state).lines)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(ask(state)).toMatchObject({ kind: 'question', slot: 'reminders' });
  });

  test('needs a daily time: "No limit" chosen before is cleared, and the time asked again', () => {
    const state = run(START, STATION, HELP_LATER(), answer({ minutes: null }), OWN);
    expect(state.answers.minutes).toBeUndefined();
    expect(keys(state)).toEqual(['ackOwnPace', 'ownPaceNeedsMinutes', 'askMinutes']);
    expect(ask(state)).toEqual({ kind: 'question', slot: 'minutes' });
  });

  test('needs a daily time: "No limit" typed at its own pace is not taken', () => {
    const state = run(START, STATION, OWN, answer({ minutes: null }, 'no limit'));
    expect(state.answers.minutes).toBeUndefined();
    expect(keys(state)).toEqual(['ownPaceNeedsMinutes', 'askMinutes']);
  });

  test('has no last day to check on: the final check is off', () => {
    const on = coachStep(
      run(START, STATION, BY_DEC_20, TEN_MIN),
      { type: 'finalCheck', on: true },
      factsOf,
    );
    expect(on.answers.finalCheck).toBe(true);
    expect(coachStep(on, OWN, factsOf).answers.finalCheck).toBe(false);
  });

  test('switching from a deadline keeps the places, time and reminders', () => {
    const full = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const state = coachStep(full, OWN, factsOf);
    expect(state.answers).toEqual({ ...full.answers, deadline: OWN_PACE, finalCheck: false });
    expect(keys(state)).toEqual(['ackOwnPace', 'ackOwnPaceMinutes', 'planUpdated']);
  });

  test('switching back to a deadline: the fit check again, answers kept', () => {
    const own = run(START, STATION, OWN, answer({ minutes: 4 }), NO_REMINDERS);
    const state = coachStep(own, BY_DEC_20, factsOf); // 2 a day: busiest 5 min > 4
    expect(state.answers).toMatchObject({ placeIds: ['station'], minutes: 4, reminderTimes: [] });
    expect(ask(state)).toMatchObject({ kind: 'fix' });
  });

  test('a journey chosen earlier is dropped (own pace is every word, no chosen day)', () => {
    const tight = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }));
    const fix = ask(tight) as Extract<CoachAsk, { kind: 'fix' }>;
    const journey = coachStep(tight, answer({ journey: fix.journey! }), factsOf);
    expect(journey.answers.journey).toBeDefined();
    expect(coachStep(journey, OWN, factsOf).answers.journey).toBeUndefined();
  });

  test('offered whenever a goal does not fit, and chosen from there it is the plan', () => {
    const tight = run(START, STATION, BY_DEC_20, answer({ minutes: 4 }), NO_REMINDERS);
    expect(ask(tight)).toMatchObject({ kind: 'fix' });
    const state = coachStep(tight, OWN, factsOf);
    expect(state.answers.deadline).toBe(OWN_PACE);
    expect(ask(state)).toEqual({ kind: 'plan' });
  });

  test('"what if at my own pace?": the estimate, nothing changed until "Change it"', () => {
    const full = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const state = coachStep(
      full,
      { type: 'whatIf', change: { deadline: OWN_PACE }, text: 'what if at my own pace?' },
      factsOf,
    );
    expect(state.answers).toEqual(full.answers);
    expect(keys(state)).toEqual(['whatIfOwnPace', 'whatIfAsk']);
    expect(last(state).lines[0].params).toEqual({ minutes: 10, finish: FINISH_AT_10 });
    expect(ask(state)).toMatchObject({ kind: 'whatIf', change: { deadline: OWN_PACE } });
  });

  test('"what if at my own pace?" without a time: says it needs one; nothing changed', () => {
    const atDeadline = run(START, STATION);
    const state = coachStep(
      atDeadline,
      { type: 'whatIf', change: { deadline: OWN_PACE }, text: '自分のペースだと？' },
      factsOf,
    );
    expect(keys(state)).toEqual(['whatIfOwnPaceMinutes', 'whatIfAsk']);
    expect(state.answers).toEqual(atDeadline.answers);
  });

  test('"when will I finish?" at its own pace: the estimate; missed days: the plan adjusts', () => {
    const state = run(START, STATION, OWN, TEN_MIN);
    const finish = coachStep(state, { type: 'question', topic: 'finish', text: 'when?' }, factsOf);
    expect(last(finish).lines[0]).toEqual({
      key: 'topicFinishJourney',
      params: { minutes: 10, finish: FINISH_AT_10 },
    });
    const missed = coachStep(state, { type: 'question', topic: 'missedDays', text: '?' }, factsOf);
    expect(keys(missed)[0]).toBe('topicMissedDaysJourney');
  });

  test('"I don\'t know" at the choice that does not fit with nothing else: own pace recommended', () => {
    journeys = false;
    reviewLoad = 70;
    const state = run(START, STATION, BY_DEC_20, answer({ minutes: 30 }));
    const helped = coachStep(state, { type: 'recommend', text: 'わからない' }, factsOf);
    expect(keys(helped)).toEqual(['recommendFixOwnPace']);
    expect(helped.answers).toEqual(state.answers);
  });
});

/** "I don't know" at the deadline: the time is asked first. */
function HELP_LATER(): CoachEvent {
  return { type: 'recommend', text: null };
}

// v5: plans offered (the engine's), the AI's words, and preferences kept.
describe("offers, the AI's words and preferences (v5)", () => {
  const ask = (state: CoachState) => last(state).ask;
  const opt = (minutes: number, finishOn: string | null = '2026-12-20'): CoachOption => ({
    id: `own-${minutes}`,
    change: { deadline: OWN_PACE, minutes },
    minutes,
    finishOn,
    newToday: 3,
  });
  const OFFER: CoachEvent = {
    type: 'offer',
    options: [opt(10), opt(15)],
    recommended: 'own-10',
    complete: false,
    text: 'それもわからない',
  };

  test('"I don\'t know" for the time with no deadline: the engine\'s plans, smallest with an estimate recommended', () => {
    const atMinutes = run(START, STATION, { type: 'recommend', text: null });
    const state = coachStep(
      atMinutes,
      { type: 'recommend', text: 'わからない', options: [opt(10, null), opt(15), opt(20)] },
      factsOf,
    );
    expect(keys(state)).toEqual(['recommendStarter']);
    expect(ask(state)).toMatchObject({ kind: 'offer', recommended: 'own-15', complete: false });
    expect(state.answers).toEqual(atMinutes.answers); // nothing chosen
  });

  test('no plans from the engine: says what it needs, as before', () => {
    const atMinutes = run(START, STATION, { type: 'recommend', text: null });
    const state = coachStep(
      atMinutes,
      { type: 'recommend', text: 'わからない', options: [] },
      factsOf,
    );
    expect(keys(state)).toEqual(['recommendMinutesUnknown']);
  });

  test('an offer changes nothing; picking a plan applies it as an answer (nothing saved)', () => {
    const atMinutes = run(START, STATION, BY_DEC_20);
    const offered = coachStep(atMinutes, OFFER, factsOf);
    expect(offered.answers).toEqual(atMinutes.answers);
    expect(ask(offered)).toMatchObject({
      kind: 'offer',
      resume: { kind: 'question', slot: 'minutes' },
    });
    const picked = coachStep(offered, { type: 'offerPick', id: 'own-15' }, factsOf);
    expect(picked.answers).toMatchObject({ deadline: OWN_PACE, minutes: 15 });
    expect(picked.confirmed).toBe(false);
    expect(ask(picked)).toMatchObject({ kind: 'question', slot: 'reminders' });
  });

  test('a recommendation that is not among the plans is dropped', () => {
    const state = coachStep(run(START, STATION), { ...OFFER, recommended: 'own-99' }, factsOf);
    expect(ask(state)).toMatchObject({ kind: 'offer', recommended: null });
  });

  test('a plan not offered can\'t be picked; "None of these" goes back to the question', () => {
    const offered = coachStep(run(START, STATION, BY_DEC_20), OFFER, factsOf);
    expect(coachStep(offered, { type: 'offerPick', id: 'own-99' }, factsOf)).toBe(offered);
    const kept = coachStep(offered, { type: 'offerKeep' }, factsOf);
    expect(keys(kept)).toEqual(['offerKept', 'askMinutes']);
    expect(kept.answers).toEqual(offered.answers);
  });

  test('left all to the coach: a pick answers what is left too (no reminders), then the plan', () => {
    const offered = coachStep(run(START, STATION), { ...OFFER, complete: true }, factsOf);
    const picked = coachStep(offered, { type: 'offerPick', id: 'own-10' }, factsOf);
    expect(picked.answers).toMatchObject({ deadline: OWN_PACE, minutes: 10, reminderTimes: [] });
    expect(ask(picked)).toEqual({ kind: 'plan' });
  });

  test('left all to the coach: reminders already chosen are kept', () => {
    const withTimes = run(START, STATION, BY_DEC_20, TEN_MIN, answer({ reminderTimes: ['07:30'] }));
    const offered = coachStep(withTimes, { ...OFFER, complete: true }, factsOf);
    const picked = coachStep(offered, { type: 'offerPick', id: 'own-15' }, factsOf);
    expect(picked.answers.reminderTimes).toEqual(['07:30']);
  });

  test('no offer where typing is not taken (folders, after saving)', () => {
    const atPlaces = run(START);
    expect(coachStep(atPlaces, OFFER, factsOf)).toBe(atPlaces);
  });

  test("the AI's words open the coach's message; the engine's lines follow", () => {
    const state = coachStep(
      run(START, STATION),
      { ...answer({ deadline: OWN_PACE }), reply: 'いいですね。' },
      factsOf,
    );
    expect(last(state).lines[0]).toEqual({ key: 'aiReply', params: { text: 'いいですね。' } });
    expect(keys(state).slice(1)).toEqual(['ackOwnPace', 'askMinutes']);
  });

  test("with the AI's words, an offer has no template intro; without them it does", () => {
    expect(keys(coachStep(run(START, STATION), OFFER, factsOf))).toEqual(['offerIntro']);
    expect(
      keys(coachStep(run(START, STATION), { ...OFFER, reply: 'まずは短めに。' }, factsOf)),
    ).toEqual(['aiReply']);
  });

  test("a clarifying question: the AI's words, the same question stays; without words, nothing", () => {
    const atMinutes = run(START, STATION, BY_DEC_20);
    const said = coachStep(
      atMinutes,
      { type: 'say', text: '日による', reply: '平日だけですか？' },
      factsOf,
    );
    expect(keys(said)).toEqual(['aiReply']);
    expect(ask(said)).toEqual(currentAsk(atMinutes));
    expect(coachStep(atMinutes, { type: 'say', text: '日による' }, factsOf)).toBe(atMinutes);
  });

  test('the AI moves to another question; folders stay tap-only', () => {
    const plan = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const asked = coachStep(plan, { type: 'ask', slot: 'reminders', text: '通知は？' }, factsOf);
    expect(ask(asked)).toMatchObject({ kind: 'question', slot: 'reminders' });
    expect(asked.answers).toEqual(plan.answers);
    expect(coachStep(plan, { type: 'ask', slot: 'places', text: 'x' }, factsOf)).toBe(plan);
  });

  test('preferences are kept, each once, and cleared when starting over', () => {
    let state = coachStep(
      run(START, STATION),
      { ...OFFER, remember: ['unsureTime', 'unsureTime'] },
      factsOf,
    );
    state = coachStep(state, { type: 'offerKeep', remember: ['delegates'] }, factsOf);
    expect(state.preferences).toEqual(['unsureTime', 'delegates']);
    state = coachStep(state, { type: 'restartAsk', text: null }, factsOf);
    expect(coachStep(state, { type: 'restart' }, factsOf).preferences).toEqual([]);
  });

  test("the AI's words only open a new message, never an earlier one", () => {
    const plan = run(START, STATION, BY_DEC_20, TEN_MIN, NO_REMINDERS);
    const switched = coachStep(plan, { type: 'finalCheck', on: true, reply: 'x' }, factsOf);
    expect(switched.entries).toEqual(plan.entries);
  });

  test('an ignored event keeps no preferences or words', () => {
    const atPlaces = run(START);
    expect(coachStep(atPlaces, { ...OFFER, remember: ['delegates'], reply: 'x' }, factsOf)).toBe(
      atPlaces,
    );
  });
});
