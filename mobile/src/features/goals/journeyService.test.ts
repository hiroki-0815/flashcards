// Adaptive goals (C9 learning journeys) against a real SQLite database with the real
// migrations and engine. Requirements (approved 2026-12-06):
// - the coach's journey keeps every word at the learner's minutes; step 1 and the estimate
//   come from one adaptive forecast, which counts reviews of words studied before;
// - the saved goal keeps the chosen day, the words and the minutes; it has no deadline, so no
//   top-ups, final check or ending by date; the estimate is the day every word is introduced
//   (or none), not memorized;
// - today's new words are worked out once a day (first read of today's list), kept across
//   sessions and restarts, with words started today counting toward them; again after
//   midnight, a change of date by time zone, or a saved change; never mid-day otherwise;
// - today's list takes reviews first, in the forecast's order and costs; reviews that don't
//   fit wait (never dropped); progress and history are never changed by planning;
// - journeys saved before become adaptive with their words, chosen day and minutes.
import type { DatabaseSync } from 'node:sqlite';

import {
  createTestDb,
  createTestDrizzle,
  drizzleFor,
  readJournal,
  upgradeTestDb,
} from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { gradeCard } from '@/features/study/reviewService';

import { finalCheckOpen } from './finalCheckService';
import { addDays, daysBetween, toDayKey } from './goalPlan';
import {
  endGoal,
  getGoal,
  getGoalProgress,
  goalShapesToday,
  pauseGoal,
  resumeGoal,
  saveGoal,
} from './goalService';
import { finishMoves, wordsStartedBy } from './journey';
import {
  getJourneyProgress,
  planJourney,
  planOwnPace,
  refreshAdaptiveDay,
  type Journey,
} from './journeyService';
import { getPlannedReminders } from './reminderService';
import { getTopUpCardIds } from './topUpService';
import { forecastAdaptiveGoal } from './workloadService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 4, 9, 0); // Fri 4 Dec 2026, 09:00 local
const today = toDayKey(T0);
const atDay = (n: number, hour = 9, minute = 0) => new Date(2026, 11, 4 + n, hour, minute);
let station: string;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  station = createFolder(db, '駅', T0).id;
});

const addWords = (n: number, folderId: string | null = station, prefix = '駅') =>
  Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `${prefix}${i}`, folderId }, new Date(T0.getTime() - 60_000 * (n - i))),
  );
const stationScope = () => [{ kind: 'folder' as const, folderId: station }];
/** 120 words by a week from now at 5 min a day: does not fit. */
const tight = () => ({ scopes: stationScope(), milestoneOn: addDays(today, 6), minutesPerDay: 5 });
const reviewRows = () =>
  sqlite
    .prepare('SELECT card_id, state, reps, stability, due FROM review_states ORDER BY card_id')
    .all();
const logCount = () =>
  (sqlite.prepare('SELECT count(*) AS n FROM review_logs').get() as { n: number }).n;
const newByDay = (journey: Journey) =>
  journey.forecast.days.map((d) => ({ day: d.day, newCards: d.newWords }));

function startJourney(now = T0): Journey {
  const journey = planJourney(db, 'ja', tight(), now)!;
  saveGoal(
    db,
    'ja',
    {
      scopes: stationScope(),
      words: journey.words,
      deadline: journey.finishOn,
      milestoneOn: journey.milestoneOn,
      minutesPerDay: 5,
    },
    now,
  );
  return journey;
}

describe('the pure rules', () => {
  test('step 1: words started already, plus the new words of each day up to the chosen day', () => {
    const days = [
      { day: '2026-12-04', newCards: 5 },
      { day: '2026-12-05', newCards: 4 },
      { day: '2026-12-06', newCards: 3 },
    ];
    expect(wordsStartedBy(days, '2026-12-05', 10)).toBe(19);
    expect(wordsStartedBy(days, '2026-12-03', 10)).toBe(10);
    expect(wordsStartedBy(days, '2026-12-31', 0)).toBe(12);
  });

  test('the estimate moves only by 2 days or more, either way', () => {
    expect(finishMoves('2026-12-20', '2026-12-21')).toBe(false);
    expect(finishMoves('2026-12-20', '2026-12-19')).toBe(false);
    expect(finishMoves('2026-12-20', '2026-12-22')).toBe(true);
    expect(finishMoves('2026-12-20', '2026-12-18')).toBe(true);
  });
});

describe('the journey the coach offers', () => {
  test('keeps every word and the minutes; every word is introduced after the chosen day', () => {
    const words = addWords(120);
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect([...journey.words].sort()).toEqual(words.map((w) => w.id).sort());
    expect(journey.finishOn! > journey.milestoneOn).toBe(true);
    expect(Math.max(...journey.forecast.days.map((d) => d.minutes))).toBeLessThanOrEqual(5);
    expect(journey.forecast.days.reduce((sum, d) => sum + d.newWords, 0)).toBe(120);
    expect(journey.forecast.allStartedOn).toBe(journey.finishOn);
  });

  test('step 1 comes from the same forecast as the estimate', () => {
    addWords(120);
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect(journey.milestoneWords).toBe(wordsStartedBy(newByDay(journey), journey.milestoneOn, 0));
    expect(journey.milestoneWords).toBeGreaterThan(0);
    expect(journey.milestoneWords).toBeLessThan(120);
  });

  test('words already started count toward step 1', () => {
    const words = addWords(120);
    for (const w of words.slice(0, 10)) gradeCard(db, w.id, 'easy', atDay(-3));
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect(journey.milestoneWords).toBe(wordsStartedBy(newByDay(journey), journey.milestoneOn, 10));
  });

  test('reviews of words studied before (anywhere) push the estimate later', () => {
    addWords(120);
    const calm = planJourney(db, 'ja', tight(), T0)!;
    // Studied in October: outside the 30 days that set the learner's pace, so only their
    // reviews differ between the two journeys.
    const old = addWords(30, null, '古');
    for (const w of old) {
      gradeCard(db, w.id, 'easy', new Date(2026, 9, 3, 9));
      gradeCard(db, w.id, 'good', new Date(2026, 9, 20, 9));
    }
    const busy = planJourney(db, 'ja', tight(), T0)!;
    expect(busy.finishOn! > calm.finishOn!).toBe(true);
  });

  test('no journey when the goal already fits, without a time limit, or without words', () => {
    addWords(10);
    expect(planJourney(db, 'ja', { ...tight(), minutesPerDay: 60 }, T0)).toBeNull();
    expect(planJourney(db, 'ja', { ...tight(), minutesPerDay: null }, T0)).toBeNull();
    const empty = createFolder(db, '空', T0);
    expect(
      planJourney(db, 'ja', { ...tight(), scopes: [{ kind: 'folder', folderId: empty.id }] }, T0),
    ).toBeNull();
  });

  test('offered even when no date can be worked out within a year: reviews first, no estimate', () => {
    addWords(20);
    // 1,500 forgotten words at 1 min a day: reviews fill every day of the year.
    const old = addWords(1500, null, '古');
    for (const w of old) gradeCard(db, w.id, 'easy', atDay(-30));
    for (const w of old) gradeCard(db, w.id, 'again', atDay(-1));
    const journey = planJourney(db, 'ja', { ...tight(), minutesPerDay: 1 }, T0)!;
    expect(journey).not.toBeNull();
    expect(journey.finishOn).toBeNull();
    expect(journey.words).toHaveLength(20);
    expect(journey.milestoneWords).toBe(0);
    // Saved, it is an adaptive goal with no estimate.
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        words: journey.words,
        deadline: journey.finishOn,
        milestoneOn: journey.milestoneOn,
        minutesPerDay: 1,
      },
      T0,
    );
    expect(getGoal(db, 'ja')).toMatchObject({ deadline: null, estimatedFinish: null });
  });

  test("what the coach shows is the plan's forecast: today's new words, its days, never over the minutes", () => {
    addWords(120);
    const journey = planJourney(db, 'ja', tight(), T0)!;
    const { forecast, preview } = journey;
    expect(preview.dailyNew).toBe(forecast.days[0].newWords);
    expect(preview.feasibility.fits).toBe(true);
    // Through the estimate: one day per forecast day up to it.
    expect(preview.days.at(-1)!.day).toBe(journey.finishOn);
    expect(preview.days.map((d) => d.newCards)).toEqual(
      forecast.days.slice(0, preview.days.length).map((d) => d.newWords),
    );
    expect(preview.busiestMinutes).toBeLessThanOrEqual(5);
    expect(preview.total).toBe(120);
  });

  test('planning saves nothing and changes no progress', () => {
    const words = addWords(120);
    gradeCard(db, words[0].id, 'good', T0);
    const before = reviewRows();
    planJourney(db, 'ja', tight(), T0);
    expect(getGoal(db, 'ja')).toBeNull();
    expect(reviewRows()).toEqual(before);
  });
});

describe('a saved adaptive goal', () => {
  test('keeps the words, the chosen day and the minutes; it has an estimate, not a deadline', () => {
    addWords(120);
    const journey = startJourney();
    const goal = getGoal(db, 'ja')!;
    expect([...goal.words!].sort()).toEqual([...journey.words].sort());
    expect(goal).toMatchObject({
      milestoneOn: journey.milestoneOn,
      deadline: null,
      estimatedFinish: journey.finishOn,
      minutesPerDay: 5,
      finishMovedFrom: null,
    });
  });

  test("what the coach showed is today's plan: the same estimate and today's new words", () => {
    addWords(120);
    const journey = startJourney();
    const plan = getTodayPlan(db, 'ja', T0);
    const goal = getGoal(db, 'ja')!;
    expect(goal.estimatedFinish).toBe(journey.finishOn);
    expect(goal.finishMovedFrom).toBeNull();
    expect(plan.newLeft).toBe(journey.forecast.days[0].newWords);
    expect(getJourneyProgress(db, 'ja', T0)).toEqual({
      milestoneOn: journey.milestoneOn,
      finishOn: journey.finishOn,
      total: 120,
      started: 0,
      established: 0,
      milestone: { passed: false, words: journey.milestoneWords },
      movedFrom: null,
    });
  });

  test('the word set is fixed: words added to the folder later stay outside', () => {
    addWords(120);
    startJourney();
    createCard(db, { term: '後', folderId: station }, atDay(1));
    expect(getJourneyProgress(db, 'ja', atDay(1))!.total).toBe(120);
  });

  test('a deleted word drops out of the goal', () => {
    const words = addWords(120);
    startJourney();
    deleteCard(db, words[0].id, T0);
    expect(getJourneyProgress(db, 'ja', T0)!.total).toBe(119);
  });

  test('started (初回学習) and memory established (記憶の定着) are told apart', () => {
    const words = addWords(120);
    startJourney();
    gradeCard(db, words[0].id, 'easy', T0); // straight to long-term review: not established yet
    gradeCard(db, words[1].id, 'good', T0); // still learning
    expect(getJourneyProgress(db, 'ja', T0)).toMatchObject({ started: 2, established: 0 });
  });

  test('after the chosen day, step 1 shows the words really started by then (no failure)', () => {
    const words = addWords(120);
    const journey = startJourney();
    const milestoneDay = daysBetween(today, journey.milestoneOn);
    for (const w of words.slice(0, 3)) gradeCard(db, w.id, 'good', atDay(milestoneDay, 20));
    for (const w of words.slice(3, 5)) gradeCard(db, w.id, 'good', atDay(milestoneDay + 1, 8));
    expect(getJourneyProgress(db, 'ja', atDay(milestoneDay + 1, 12))!.milestone).toEqual({
      passed: true,
      words: 3,
    });
  });

  test('changing the minutes keeps it adaptive (chosen day, words, estimate); other folders make it ordinary', () => {
    addWords(120);
    const journey = startJourney();
    const formDate = addDays(today, 3); // the form's date is not an estimate
    saveGoal(db, 'ja', { scopes: stationScope(), deadline: formDate, minutesPerDay: 10 }, T0);
    expect(getGoal(db, 'ja')).toMatchObject({
      milestoneOn: journey.milestoneOn,
      deadline: null,
      estimatedFinish: journey.finishOn,
      minutesPerDay: 10,
    });
    const food = createFolder(db, '食', T0).id;
    addWords(3, food, '食');
    saveGoal(db, 'ja', { scopes: [{ kind: 'folder', folderId: food }], deadline: formDate }, T0);
    expect(getGoal(db, 'ja')).toMatchObject({ milestoneOn: null, deadline: formDate });
  });

  test('an adaptive goal needs minutes a day (a programming error otherwise)', () => {
    addWords(5);
    expect(() =>
      saveGoal(
        db,
        'ja',
        { scopes: stationScope(), deadline: null, milestoneOn: addDays(today, 6) },
        T0,
      ),
    ).toThrow(/needs minutes/);
  });

  test('an ordinary goal still needs a deadline, today or later', () => {
    addWords(5);
    expect(() => saveGoal(db, 'ja', { scopes: stationScope(), deadline: null }, T0)).toThrow(
      expect.objectContaining({ code: 'goal/deadline-past' }),
    );
  });
});

describe("today's new words: worked out once a day, then kept", () => {
  test('kept across reads (sessions, restarts) and as words are studied: those count toward it', () => {
    const words = addWords(120);
    startJourney();
    const first = getTodayPlan(db, 'ja', atDay(0, 9));
    expect(first.newLeft).toBeGreaterThan(1);
    const allocation = getGoal(db, 'ja')!.newWordsToday;
    gradeCard(db, words[0].id, 'good', atDay(0, 10));
    const later = getTodayPlan(db, 'ja', atDay(0, 11));
    expect(getGoal(db, 'ja')!.newWordsToday).toBe(allocation);
    expect(later.newLeft).toBe(first.newLeft - 1);
    expect(getGoalProgress(db, 'ja', atDay(0, 11))!.plan).toMatchObject({
      dailyNew: allocation,
      doneToday: 1,
    });
  });

  test('not worked out again during the day, even when words are deleted or reviews change', () => {
    const words = addWords(120);
    startJourney();
    getTodayPlan(db, 'ja', atDay(0, 9));
    const allocation = getGoal(db, 'ja')!.newWordsToday;
    for (const w of words.slice(60)) deleteCard(db, w.id, atDay(0, 12));
    expect(refreshAdaptiveDay(db, 'ja', atDay(0, 13))).toBeNull();
    expect(getGoal(db, 'ja')!.newWordsToday).toBe(allocation);
  });

  test('a new day after midnight gets its own new words (the previous ones are not carried)', () => {
    const words = addWords(120);
    startJourney();
    getTodayPlan(db, 'ja', atDay(0, 23, 50));
    for (const w of words.slice(0, 3)) gradeCard(db, w.id, 'good', atDay(0, 23, 55));
    getTodayPlan(db, 'ja', atDay(1, 0, 5));
    const goal = getGoal(db, 'ja')!;
    expect(goal.estimatedOn).toBe(addDays(today, 1));
    expect(getGoalProgress(db, 'ja', atDay(1, 0, 5))!.plan.doneToday).toBe(0);
  });

  test('a clock moved to another date (e.g. a time zone change) works the day out for that date', () => {
    addWords(120);
    startJourney();
    getTodayPlan(db, 'ja', atDay(1, 0, 30));
    expect(getGoal(db, 'ja')!.estimatedOn).toBe(addDays(today, 1));
    // Back to the evening before (a time zone to the west): that date is worked out again.
    getTodayPlan(db, 'ja', atDay(0, 22));
    expect(getGoal(db, 'ja')!.estimatedOn).toBe(today);
    // A later hour of the same date keeps it.
    const allocation = getGoal(db, 'ja')!.newWordsToday;
    expect(refreshAdaptiveDay(db, 'ja', atDay(0, 23))).toBeNull();
    expect(getGoal(db, 'ja')!.newWordsToday).toBe(allocation);
  });

  test('a saved change works the day out again; words already started today still count', () => {
    const words = addWords(120);
    const journey = startJourney();
    getTodayPlan(db, 'ja', atDay(0, 9));
    for (const w of words.slice(0, 2)) gradeCard(db, w.id, 'good', atDay(0, 10));
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: journey.finishOn, minutesPerDay: 30 },
      atDay(0, 11),
    );
    expect(getGoal(db, 'ja')!.newWordsToday).toBeNull();
    getTodayPlan(db, 'ja', atDay(0, 11));
    const goal = getGoal(db, 'ja')!;
    expect(goal.estimatedOn).toBe(today);
    expect(goal.newWordsToday).toBeGreaterThanOrEqual(2);
    expect(getGoalProgress(db, 'ja', atDay(0, 11))!.plan.doneToday).toBe(2);
    // The 2 started count toward it: what is left is the forecast's new words from now.
    const forecast = forecastAdaptiveGoal(db, 'ja', { ...goal, minutesPerDay: 30 }, atDay(0, 11));
    expect(getTodayPlan(db, 'ja', atDay(0, 11)).newLeft).toBe(forecast.days[0].newWords);
  });

  test("a new day never uses the day before's new words, even before it is worked out", () => {
    addWords(120);
    startJourney();
    getTodayPlan(db, 'ja', atDay(0, 9));
    expect(getGoal(db, 'ja')!.newWordsToday).toBeGreaterThan(0);
    expect(getGoalProgress(db, 'ja', atDay(1, 7))!.plan.dailyNew).toBe(0);
  });

  test("paused: nothing is worked out; resumed the same day, today's new words are kept", () => {
    addWords(120);
    startJourney();
    getTodayPlan(db, 'ja', atDay(0, 9));
    const allocation = getGoal(db, 'ja')!.newWordsToday;
    pauseGoal(db, 'ja', atDay(0, 10));
    expect(refreshAdaptiveDay(db, 'ja', atDay(1, 9))).toBeNull();
    expect(getGoal(db, 'ja')!.estimatedOn).toBe(today);
    resumeGoal(db, 'ja', atDay(0, 12)); // same day
    expect(getGoal(db, 'ja')!.newWordsToday).toBe(allocation);
  });
});

describe('the estimate follows real progress', () => {
  test('ahead: it moves earlier; chosen day, words, minutes and progress stay', () => {
    const words = addWords(120);
    const journey = startJourney();
    getTodayPlan(db, 'ja', T0);
    for (const w of words.slice(0, 40)) gradeCard(db, w.id, 'easy', atDay(0, 19));
    const before = { reviews: reviewRows(), logs: logCount() };
    const move = refreshAdaptiveDay(db, 'ja', atDay(1, 7))!;
    expect(move.from).toBe(journey.finishOn);
    expect(move.to < journey.finishOn!).toBe(true);
    const goal = getGoal(db, 'ja')!;
    expect(goal).toMatchObject({
      estimatedFinish: move.to,
      milestoneOn: journey.milestoneOn,
      minutesPerDay: 5,
      finishMovedFrom: journey.finishOn,
    });
    expect([...goal.words!].sort()).toEqual([...journey.words].sort());
    expect(reviewRows()).toEqual(before.reviews);
    expect(logCount()).toBe(before.logs);
    expect(getJourneyProgress(db, 'ja', atDay(1, 7))!.movedFrom).toBe(journey.finishOn);
  });

  test('behind: it moves later instead of making each day longer', () => {
    addWords(120);
    const journey = startJourney();
    getTodayPlan(db, 'ja', T0);
    const move = refreshAdaptiveDay(db, 'ja', atDay(5, 7))!; // nothing studied for 5 days
    expect(move.to > journey.finishOn!).toBe(true);
    const goal = getGoal(db, 'ja')!;
    expect(goal.minutesPerDay).toBe(5);
    const forecast = forecastAdaptiveGoal(db, 'ja', { ...goal, minutesPerDay: 5 }, atDay(5, 7));
    expect(Math.max(...forecast.days.map((d) => d.minutes))).toBeLessThanOrEqual(5);
  });

  test('no move is told on the day the goal is saved, whatever estimate it was saved with', () => {
    addWords(120);
    const journey = planJourney(db, 'ja', tight(), T0)!;
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        words: journey.words,
        deadline: addDays(journey.finishOn!, 30),
        milestoneOn: journey.milestoneOn,
        minutesPerDay: 5,
      },
      T0,
    );
    expect(refreshAdaptiveDay(db, 'ja', atDay(0, 10))).toBeNull();
    expect(getGoal(db, 'ja')).toMatchObject({
      estimatedFinish: journey.finishOn,
      finishMovedFrom: null,
    });
  });

  test('the move is told on its day only', () => {
    addWords(120);
    const journey = startJourney();
    getTodayPlan(db, 'ja', T0);
    refreshAdaptiveDay(db, 'ja', atDay(5, 7));
    expect(getJourneyProgress(db, 'ja', atDay(5, 9))!.movedFrom).toBe(journey.finishOn);
    refreshAdaptiveDay(db, 'ja', atDay(6, 7));
    expect(getJourneyProgress(db, 'ja', atDay(6, 9))!.movedFrom).toBeNull();
  });

  test('ordinary and fewer-words goals are never worked out this way', () => {
    const words = addWords(120);
    const deadline = addDays(today, 6);
    saveGoal(db, 'ja', { scopes: stationScope(), deadline, minutesPerDay: 5 }, T0);
    expect(refreshAdaptiveDay(db, 'ja', atDay(3, 7))).toBeNull();
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        deadline,
        minutesPerDay: 5,
        words: words.slice(0, 20).map((w) => w.id),
      },
      T0,
    );
    expect(refreshAdaptiveDay(db, 'ja', atDay(3, 7))).toBeNull();
    expect(getGoal(db, 'ja')).toMatchObject({ deadline, milestoneOn: null, newWordsToday: null });
  });
});

describe("today's list for an adaptive goal", () => {
  /** Words studied before and forgotten yesterday ("Again"): due again today. */
  function dueReviews(n: number) {
    const old = addWords(n, null, '古');
    for (const w of old) gradeCard(db, w.id, 'easy', atDay(-30));
    for (const w of old) gradeCard(db, w.id, 'again', atDay(-1));
    return old;
  }
  const adaptive = (minutesPerDay: number) =>
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: null, milestoneOn: addDays(today, 6), minutesPerDay },
      T0,
    );

  test('reviews first: while they fill the time, no new words; the rest wait, none dropped', () => {
    addWords(120);
    dueReviews(150);
    adaptive(5);
    const before = reviewRows();
    const plan = getTodayPlan(db, 'ja', T0);
    expect(plan.newLeft).toBe(0);
    expect(plan.reviewsLeft).toBeGreaterThan(0);
    expect(plan.reviewsLeft).toBeLessThan(150);
    expect(reviewRows()).toEqual(before); // planning changes no progress: the rest stay due
  });

  test("the list's reviews and new words are the forecast's first day (one rule)", () => {
    addWords(120);
    // Long-term reviews, overdue: each costs a little more than one answer (it may be
    // forgotten), so only the forecast's costing takes the same number.
    const learned = addWords(60, null, '習');
    for (const w of learned) gradeCard(db, w.id, 'easy', atDay(-60));
    adaptive(5);
    const forecast = forecastAdaptiveGoal(
      db,
      'ja',
      { ...getGoal(db, 'ja')!, minutesPerDay: 5 },
      T0,
    );
    const plan = getTodayPlan(db, 'ja', T0);
    expect(forecast.days[0].reviews).toBeGreaterThan(0);
    expect(plan.reviewsLeft).toBe(forecast.days[0].reviews);
    expect(plan.newLeft).toBe(forecast.days[0].newWords);
  });

  test('no estimate (reviews alone fill the time all year): the goal goes on with reviews', () => {
    addWords(20);
    // 1,500 forgotten words at 1 min a day: more reviews than a year of days can take.
    dueReviews(1500);
    adaptive(1);
    const plan = getTodayPlan(db, 'ja', T0);
    const progress = getGoalProgress(db, 'ja', T0)!;
    expect(progress.goal.estimatedFinish).toBeNull();
    expect(goalShapesToday(progress)).toBe(true);
    expect(plan.reviewsLeft).toBeGreaterThan(0);
    expect(plan.newLeft).toBe(0);
  });
});

describe('no deadline: nothing tied to one happens', () => {
  test('no top-ups, no final check, never expires (even long after the estimate and chosen day)', () => {
    addWords(120);
    startJourney();
    sqlite.prepare('UPDATE study_plans SET final_check = 1').run();
    const goal = getGoal(db, 'ja')!;
    for (const day of [0, 6, 40, 400]) {
      expect(getTopUpCardIds(db, 'ja', atDay(day))).toEqual([]);
      expect(finalCheckOpen(goal, atDay(day))).toBe(false);
      expect(goalShapesToday(getGoalProgress(db, 'ja', atDay(day)))).toBe(true);
    }
  });

  test('reminders go on after the chosen day', () => {
    addWords(120);
    const journey = startJourney();
    sqlite.prepare(`UPDATE study_plans SET reminder_times = '["07:30"]'`).run();
    const after = atDay(daysBetween(today, journey.milestoneOn) + 1, 6);
    expect(getPlannedReminders(db, 'ja', after).length).toBeGreaterThan(0);
  });

  test('ended by the learner: "cancelled"; every word and its progress stay', () => {
    const words = addWords(120);
    startJourney();
    gradeCard(db, words[0].id, 'good', T0);
    const before = reviewRows();
    endGoal(db, 'ja', atDay(400));
    expect(sqlite.prepare('SELECT status FROM study_plans').get()).toEqual({
      status: 'cancelled',
    });
    expect(reviewRows()).toEqual(before);
  });
});

describe('after every word is introduced', () => {
  test('no new words; reviews go on; the estimate stays the day it happened; the goal stays', () => {
    const words = addWords(30);
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        deadline: null,
        milestoneOn: addDays(today, 6),
        minutesPerDay: 60,
      },
      T0,
    );
    for (const w of words) gradeCard(db, w.id, 'good', atDay(0, 10));
    refreshAdaptiveDay(db, 'ja', atDay(1, 7));
    expect(getGoal(db, 'ja')!.estimatedFinish).toBe(addDays(today, 1));
    refreshAdaptiveDay(db, 'ja', atDay(3, 7));
    const progress = getGoalProgress(db, 'ja', atDay(3, 7))!;
    expect(progress.goal.estimatedFinish).toBe(addDays(today, 1));
    expect(progress.plan).toMatchObject({ status: 'all-started', dailyNew: 0 });
    expect(goalShapesToday(progress)).toBe(true);
    // The words' reviews keep coming (FSRS as always).
    expect(getTodayPlan(db, 'ja', atDay(3, 7)).reviewsLeft).toBeGreaterThan(0);
    expect(getJourneyProgress(db, 'ja', atDay(3, 7))).toMatchObject({
      started: 30,
      established: 0,
    });
  });
});

test('a journey saved before adaptive pacing becomes adaptive: words, chosen day, minutes, progress kept', () => {
  const words = addWords(120);
  const journey = startJourney();
  gradeCard(db, words[0].id, 'good', T0);
  // As journeys were stored: the deadline column held the finish, estimated on its own day.
  sqlite
    .prepare(
      "UPDATE study_plans SET deadline = '2026-12-28', estimated_on = '2026-12-03', new_words_today = NULL",
    )
    .run();
  const before = reviewRows();
  const goal = getGoal(db, 'ja')!;
  expect(goal).toMatchObject({
    deadline: null,
    estimatedFinish: '2026-12-28',
    milestoneOn: journey.milestoneOn,
    minutesPerDay: 5,
  });
  expect([...goal.words!].sort()).toEqual([...journey.words].sort());
  const plan = getTodayPlan(db, 'ja', atDay(1, 9));
  expect(getGoal(db, 'ja')!.estimatedOn).toBe(addDays(today, 1));
  expect(plan.newLeft).toBeGreaterThan(0);
  expect(reviewRows()).toEqual(before);
});

test('a phone upgraded with a journey from before: the app reads it as adaptive and plans the day', async () => {
  // A database as it was before migration 0013, with a journey saved the old way.
  const before = readJournal().findIndex((e) => e.tag.startsWith('0013_'));
  const old = await createTestDb(before);
  const at = T0.getTime();
  old
    .prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, milestone_on, estimated_on, created_at, updated_at)
       VALUES ('plan', 'ja', 'active', 'words', '2026-12-28', '2026-12-01', 5, '[]', 0,
         '2026-12-10', '2026-12-03', ?, ?)`,
    )
    .run(at, at);
  for (let i = 0; i < 40; i++) {
    old
      .prepare(
        'INSERT INTO cards (id, term, term_normalized, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(`c${i}`, `語${i}`, `語${i}`, at - 60_000 * (40 - i), at);
    old
      .prepare(
        `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
         VALUES (?, 'plan', ?, ?, ?)`,
      )
      .run(`w${i}`, `c${i}`, at, at);
  }
  old
    .prepare(
      `INSERT INTO study_plan_targets (id, plan_id, kind, created_at, updated_at)
       VALUES ('t', 'plan', 'library', ?, ?)`,
    )
    .run(at, at);
  await upgradeTestDb(old, before);
  const upgraded = drizzleFor(old);

  expect(getGoal(upgraded, 'ja')).toMatchObject({
    deadline: null,
    estimatedFinish: '2026-12-28',
    milestoneOn: '2026-12-10',
    minutesPerDay: 5,
    newWordsToday: null,
  });
  expect(getGoal(upgraded, 'ja')!.words).toHaveLength(40);
  const plan = getTodayPlan(upgraded, 'ja', T0);
  expect(plan.newLeft).toBeGreaterThan(0);
  expect(getGoal(upgraded, 'ja')).toMatchObject({ estimatedOn: today, milestoneOn: '2026-12-10' });
  expect(getTopUpCardIds(upgraded, 'ja', atDay(20))).toEqual([]);
});

describe('"At my own pace": adaptive from the start, no chosen day (C11)', () => {
  function startOwnPace(minutesPerDay = 5, now = T0) {
    const own = planOwnPace(db, 'ja', { scopes: stationScope(), minutesPerDay }, now)!;
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        words: own.words,
        deadline: own.finishOn,
        adaptive: true,
        milestoneOn: null,
        minutesPerDay,
      },
      now,
    );
    return own;
  }
  const planRow = () =>
    sqlite
      .prepare('SELECT deadline, milestone_on, adaptive, minutes_per_day FROM study_plans')
      .get();

  test('saved with no date of its own: no deadline, no chosen day; the estimate only', () => {
    addWords(120);
    const own = startOwnPace();
    expect(own.finishOn).not.toBeNull();
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: true,
      milestoneOn: null,
      deadline: null,
      estimatedFinish: own.finishOn,
      minutesPerDay: 5,
    });
    expect(planRow()).toEqual({
      deadline: own.finishOn,
      milestone_on: null,
      adaptive: 1,
      minutes_per_day: 5,
    });
  });

  test('the same plan as a journey: the adaptive forecast for the same words and minutes', () => {
    addWords(120);
    const own = planOwnPace(db, 'ja', { scopes: stationScope(), minutesPerDay: 5 }, T0)!;
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect(own.words).toEqual(journey.words);
    expect(own.finishOn).toBe(journey.finishOn);
    expect(newByDay(own as Journey)).toEqual(newByDay(journey));
  });

  test("today's list follows it; the goal details have no step 1", () => {
    addWords(120);
    const own = startOwnPace();
    expect(getTodayPlan(db, 'ja', T0).newLeft).toBe(own.forecast.days[0].newWords);
    expect(getJourneyProgress(db, 'ja', T0)).toEqual({
      milestoneOn: null,
      finishOn: own.finishOn,
      total: 120,
      started: 0,
      established: 0,
      milestone: null,
      movedFrom: null,
    });
  });

  test('no estimate yet (reviews fill the time): saved and planned all the same, no date made up', () => {
    addWords(20);
    // As for journeys: 1,500 forgotten words at 1 min a day fill every day of the year.
    const old = addWords(1500, null, '古');
    for (const w of old) gradeCard(db, w.id, 'easy', atDay(-30));
    for (const w of old) gradeCard(db, w.id, 'again', atDay(-1));
    const own = startOwnPace(1);
    expect(own.finishOn).toBeNull();
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: true,
      estimatedFinish: null,
      milestoneOn: null,
    });
    expect(() => getTodayPlan(db, 'ja', T0)).not.toThrow();
    expect(getJourneyProgress(db, 'ja', T0)).toMatchObject({ finishOn: null, milestone: null });
  });

  test('needs minutes a day', () => {
    addWords(10);
    expect(() =>
      saveGoal(
        db,
        'ja',
        { scopes: stationScope(), deadline: null, adaptive: true, minutesPerDay: null },
        T0,
      ),
    ).toThrow(/needs minutes/);
  });

  test('the estimate follows progress, as for a journey (once a day)', () => {
    addWords(120);
    startOwnPace();
    sqlite
      .prepare("UPDATE study_plans SET deadline = '2026-12-05', estimated_on = '2026-12-03'")
      .run();
    expect(refreshAdaptiveDay(db, 'ja', T0)).toMatchObject({ from: '2026-12-05' });
    expect(getGoal(db, 'ja')).toMatchObject({ estimatedOn: today, milestoneOn: null });
  });

  test('no deadline: no top-ups, no final check, never expires', () => {
    addWords(120);
    startOwnPace();
    sqlite.prepare('UPDATE study_plans SET final_check = 1').run();
    const goal = getGoal(db, 'ja')!;
    for (const day of [0, 40, 400]) {
      expect(getTopUpCardIds(db, 'ja', atDay(day))).toEqual([]);
      expect(finalCheckOpen(goal, atDay(day))).toBe(false);
      expect(goalShapesToday(getGoalProgress(db, 'ja', atDay(day)))).toBe(true);
    }
  });

  test('a change of minutes (same places) keeps it at its own pace, with no day', () => {
    addWords(120);
    startOwnPace();
    saveGoal(db, 'ja', { scopes: stationScope(), deadline: null, minutesPerDay: 10 }, atDay(1));
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: true,
      milestoneOn: null,
      minutesPerDay: 10,
    });
  });

  test('switching: own pace → a deadline → own pace; progress is kept', () => {
    const words = addWords(30);
    startOwnPace();
    gradeCard(db, words[0].id, 'good', T0);
    const before = reviewRows();
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        deadline: addDays(today, 30),
        adaptive: false,
        milestoneOn: null,
        minutesPerDay: 15,
      },
      atDay(1),
    );
    expect(getGoal(db, 'ja')).toMatchObject({
      adaptive: false,
      deadline: addDays(today, 30),
      milestoneOn: null,
    });
    startOwnPace(5, atDay(2));
    expect(getGoal(db, 'ja')).toMatchObject({ adaptive: true, deadline: null, milestoneOn: null });
    expect(reviewRows()).toEqual(before);
    expect(logCount()).toBe(1);
  });

  test('a journey keeps its chosen day (adaptive with step 1, as before)', () => {
    addWords(120);
    const journey = startJourney();
    expect(getGoal(db, 'ja')).toMatchObject({ adaptive: true, milestoneOn: journey.milestoneOn });
  });

  test('a chosen day needs an adaptive goal', () => {
    addWords(10);
    expect(() =>
      saveGoal(
        db,
        'ja',
        {
          scopes: stationScope(),
          deadline: addDays(today, 9),
          adaptive: false,
          milestoneOn: addDays(today, 3),
        },
        T0,
      ),
    ).toThrow(/Only an adaptive goal/);
  });
});
