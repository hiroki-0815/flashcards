// Learning journeys (C9) against a real SQLite database with the real migrations and engine.
// Requirements (approved 2026-12-06): when a goal does not fit by the chosen day, the coach
// offers every word in two steps at the learner's minutes; step 1's number comes from the same
// forecast as the finish; the finish accounts for reviews of words already studied; the word
// set is fixed; the finish moves earlier or later with real progress (at most once a day,
// before studying, never before the chosen day, by 2+ days), keeping the minutes, the chosen
// day and all progress; ordinary and fewer-words goals are unchanged.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { gradeCard } from '@/features/study/reviewService';

import { addDays, daysBetween, toDayKey } from './goalPlan';
import { getGoal, getGoalProgress, pauseGoal, resumeGoal, saveGoal } from './goalService';
import { finishMoves, wordsStartedBy } from './journey';
import { adjustJourney, getJourneyProgress, planJourney, type Journey } from './journeyService';
import { checkGoal, forecastGoal, previewGoal } from './workloadService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 4, 9, 0); // Fri 4 Dec 2026, 09:00 local
const today = toDayKey(T0);
const atDay = (n: number, hour = 9) => new Date(2026, 11, 4 + n, hour, 0);
let station: string;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  station = createFolder(db, '駅', T0).id;
});

const addWords = (n: number, folderId: string | null = station, prefix = '駅', database = db) =>
  Array.from({ length: n }, (_, i) =>
    createCard(
      database,
      { term: `${prefix}${i}`, folderId },
      new Date(T0.getTime() - 60_000 * (n - i)),
    ),
  );
const stationScope = () => [{ kind: 'folder' as const, folderId: station }];
/** 120 words by a week from now at 5 min a day: does not fit (as in the fewer-words tests). */
const tight = () => ({ scopes: stationScope(), milestoneOn: addDays(today, 6), minutesPerDay: 5 });
const reviewRows = () =>
  sqlite
    .prepare('SELECT card_id, state, reps, stability, due FROM review_states ORDER BY card_id')
    .all();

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

describe('the step-1 count (pure)', () => {
  test('words started already, plus the new words of each day up to the chosen day', () => {
    const days = [
      { day: '2026-12-04', newCards: 5 },
      { day: '2026-12-05', newCards: 4 },
      { day: '2026-12-06', newCards: 3 },
    ];
    expect(wordsStartedBy(days, '2026-12-05', 10)).toBe(19);
    expect(wordsStartedBy(days, '2026-12-03', 10)).toBe(10);
    expect(wordsStartedBy(days, '2026-12-31', 0)).toBe(12);
  });

  test('the finish moves only by 2 days or more, either way', () => {
    expect(finishMoves('2026-12-20', '2026-12-21')).toBe(false);
    expect(finishMoves('2026-12-20', '2026-12-19')).toBe(false);
    expect(finishMoves('2026-12-20', '2026-12-22')).toBe(true);
    expect(finishMoves('2026-12-20', '2026-12-18')).toBe(true);
  });
});

describe('planning a journey', () => {
  test('keeps every word, finishes later, and fits the minutes all the way', () => {
    const words = addWords(120);
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect([...journey.words].sort()).toEqual(words.map((w) => w.id).sort());
    expect(journey.finishOn > journey.milestoneOn).toBe(true);
    expect(journey.preview.feasibility.fits).toBe(true);
    expect(journey.preview.total).toBe(120);
    // The finish is the earliest that fits: a day earlier does not.
    const shape = { scopes: stationScope(), words: journey.words, minutesPerDay: 5 };
    expect(
      checkGoal(db, 'ja', { ...shape, deadline: addDays(journey.finishOn, -1) }, T0).fits,
    ).toBe(false);
  });

  test('step 1 comes from the same forecast as the finish, and is part of the words', () => {
    addWords(120);
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect(journey.milestoneWords).toBe(
      wordsStartedBy(journey.preview.days, journey.milestoneOn, 0),
    );
    expect(journey.milestoneWords).toBeGreaterThan(0);
    expect(journey.milestoneWords).toBeLessThan(120);
  });

  test('words already started count toward step 1', () => {
    const words = addWords(120);
    for (const w of words.slice(0, 10)) gradeCard(db, w.id, 'easy', atDay(-3));
    const journey = planJourney(db, 'ja', tight(), T0)!;
    expect(journey.milestoneWords).toBe(
      wordsStartedBy(journey.preview.days, journey.milestoneOn, 10),
    );
  });

  test('reviews of words studied before (anywhere) push the finish later', async () => {
    addWords(120);
    const calm = planJourney(db, 'ja', tight(), T0)!;
    // Studied in October: outside the 30 days that set the learner's pace, so only their
    // reviews differ between the two journeys.
    const old = addWords(10, null, '古');
    for (const w of old) {
      gradeCard(db, w.id, 'easy', new Date(2026, 9, 3, 9));
      gradeCard(db, w.id, 'good', new Date(2026, 9, 20, 9));
    }
    const busy = planJourney(db, 'ja', tight(), T0)!;
    expect(busy.finishOn > calm.finishOn).toBe(true);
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

  test('planning saves nothing and changes no progress', () => {
    const words = addWords(120);
    gradeCard(db, words[0].id, 'good', T0);
    const before = reviewRows();
    planJourney(db, 'ja', tight(), T0);
    expect(getGoal(db, 'ja')).toBeNull();
    expect(reviewRows()).toEqual(before);
  });
});

describe('a saved journey', () => {
  test('what was shown is what is saved: the words, the chosen day, the finish, step 1', () => {
    addWords(120);
    const journey = startJourney();
    const goal = getGoal(db, 'ja')!;
    expect([...goal.words!].sort()).toEqual([...journey.words].sort());
    expect(goal).toMatchObject({
      milestoneOn: journey.milestoneOn,
      deadline: journey.finishOn,
      minutesPerDay: 5,
      estimatedOn: today,
      finishMovedFrom: null,
    });
    const progress = getJourneyProgress(db, 'ja', T0)!;
    expect(progress).toEqual({
      milestoneOn: journey.milestoneOn,
      finishOn: journey.finishOn,
      total: 120,
      started: 0,
      learned: 0,
      milestone: { passed: false, words: journey.milestoneWords },
      movedFrom: null,
    });
    // Today's share is the journey's (the plan to the finish), not "everything by the chosen day".
    expect(getGoalProgress(db, 'ja', T0)!.plan.dailyNew).toBe(journey.preview.dailyNew);
  });

  test('the word set is fixed: words added to the folder later stay outside', () => {
    addWords(120);
    startJourney();
    createCard(db, { term: '後', folderId: station }, atDay(1));
    expect(getJourneyProgress(db, 'ja', atDay(1))!.total).toBe(120);
  });

  test('a deleted word drops out of the journey', () => {
    const words = addWords(120);
    startJourney();
    deleteCard(db, words[0].id, T0);
    expect(getJourneyProgress(db, 'ja', T0)!.total).toBe(119);
  });

  test('step 1 counts the words started so far plus those the plan still brings by then', () => {
    const words = addWords(120);
    const journey = startJourney();
    for (const w of words.slice(0, 10)) gradeCard(db, w.id, 'good', atDay(0, 19));
    const now = atDay(0, 20);
    const goal = getGoal(db, 'ja')!;
    expect(getJourneyProgress(db, 'ja', now)!.milestone).toEqual({
      passed: false,
      words: wordsStartedBy(forecastGoal(db, 'ja', goal, now).days, journey.milestoneOn, 10),
    });
  });

  test('started and learned are told apart', () => {
    const words = addWords(120);
    startJourney();
    gradeCard(db, words[0].id, 'easy', T0); // straight to long-term review
    gradeCard(db, words[1].id, 'good', T0); // still learning
    expect(getJourneyProgress(db, 'ja', T0)).toMatchObject({ started: 2, learned: 1 });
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

  test('changing only the minutes keeps the chosen day; changing folders or the finish before it ends the journey', () => {
    addWords(120);
    const journey = startJourney();
    const base = { scopes: stationScope(), deadline: journey.finishOn };
    saveGoal(db, 'ja', { ...base, minutesPerDay: 10 }, T0);
    expect(getGoal(db, 'ja')!.milestoneOn).toBe(journey.milestoneOn);
    saveGoal(db, 'ja', { ...base, deadline: addDays(journey.milestoneOn, -1) }, T0);
    expect(getGoal(db, 'ja')!.milestoneOn).toBeNull();
  });

  test('a chosen day after the finish is refused (a programming error)', () => {
    addWords(5);
    expect(() =>
      saveGoal(
        db,
        'ja',
        { scopes: stationScope(), deadline: addDays(today, 5), milestoneOn: addDays(today, 6) },
        T0,
      ),
    ).toThrow(/Invalid milestone/);
  });
});

describe('the finish follows real progress', () => {
  test('nothing moves on the day the journey was set', () => {
    addWords(120);
    const journey = startJourney();
    expect(adjustJourney(db, 'ja', atDay(0, 20))).toBeNull();
    expect(getGoal(db, 'ja')!.deadline).toBe(journey.finishOn);
  });

  test('ahead: the finish moves earlier, minutes, chosen day, words and progress stay', () => {
    const words = addWords(120);
    const journey = startJourney();
    for (const w of words.slice(0, 40)) gradeCard(db, w.id, 'easy', atDay(0, 19));
    const before = { reviews: reviewRows(), counts: getJourneyProgress(db, 'ja', atDay(1)) };
    const move = adjustJourney(db, 'ja', atDay(1, 7))!;
    expect(move.from).toBe(journey.finishOn);
    expect(move.to < journey.finishOn).toBe(true);
    const goal = getGoal(db, 'ja')!;
    expect(goal).toMatchObject({
      deadline: move.to,
      milestoneOn: journey.milestoneOn,
      minutesPerDay: 5,
      startedOn: toDayKey(atDay(1)),
      finishMovedFrom: journey.finishOn,
    });
    expect([...goal.words!].sort()).toEqual([...journey.words].sort());
    expect(reviewRows()).toEqual(before.reviews);
    expect(getJourneyProgress(db, 'ja', atDay(1, 7))).toMatchObject({
      started: before.counts!.started,
      learned: before.counts!.learned,
      movedFrom: journey.finishOn,
    });
    // The new plan fits the same minutes.
    expect(checkGoal(db, 'ja', { ...goal, minutesPerDay: 5 }, atDay(1, 7)).fits).toBe(true);
  });

  test('behind: the finish moves later instead of making each day heavier', () => {
    addWords(120);
    const journey = startJourney();
    const move = adjustJourney(db, 'ja', atDay(5, 7))!; // nothing studied for 5 days
    expect(move.to > journey.finishOn).toBe(true);
    const goal = getGoal(db, 'ja')!;
    expect(goal.minutesPerDay).toBe(5);
    expect(forecastGoal(db, 'ja', goal, atDay(5, 7)).busiest!.minutes).toBeLessThanOrEqual(5);
  });

  test('never before the chosen day: far ahead, it finishes on that day', () => {
    const words = addWords(120);
    const journey = startJourney();
    for (const w of words.slice(0, 119)) gradeCard(db, w.id, 'easy', atDay(0, 19));
    const move = adjustJourney(db, 'ja', atDay(1, 7))!;
    expect(move.to).toBe(journey.milestoneOn);
  });

  test("not after studying today: today's list never changes mid-day; tried again tomorrow", () => {
    const words = addWords(120);
    const journey = startJourney();
    gradeCard(db, words[0].id, 'good', atDay(5, 7));
    expect(adjustJourney(db, 'ja', atDay(5, 8))).toBeNull();
    expect(getGoal(db, 'ja')!.deadline).toBe(journey.finishOn);
    expect(adjustJourney(db, 'ja', atDay(6, 7))).not.toBeNull();
  });

  test('the finish stays put for the rest of the day, even if words are deleted', () => {
    const words = addWords(120);
    const journey = startJourney();
    for (const w of words.slice(0, 60)) deleteCard(db, w.id, atDay(0, 12));
    expect(adjustJourney(db, 'ja', atDay(0, 13))).toBeNull();
    expect(getGoal(db, 'ja')!.deadline).toBe(journey.finishOn);
    expect(adjustJourney(db, 'ja', atDay(1, 7))!.to < journey.finishOn).toBe(true);
  });

  test('at most once a day', () => {
    addWords(120);
    startJourney();
    expect(adjustJourney(db, 'ja', atDay(5, 7))).not.toBeNull();
    expect(adjustJourney(db, 'ja', atDay(5, 8))).toBeNull();
  });

  test('the move is told on its day only; saving the goal again clears it', () => {
    addWords(120);
    const journey = startJourney();
    adjustJourney(db, 'ja', atDay(5, 7));
    expect(getJourneyProgress(db, 'ja', atDay(5, 9))!.movedFrom).toBe(journey.finishOn);
    expect(getJourneyProgress(db, 'ja', atDay(6, 9))!.movedFrom).toBeNull();
  });

  test('paused: the finish does not move; after resuming it is estimated again', () => {
    addWords(120);
    const journey = startJourney();
    pauseGoal(db, 'ja', atDay(1));
    expect(adjustJourney(db, 'ja', atDay(5, 7))).toBeNull();
    expect(getGoal(db, 'ja')!.deadline).toBe(journey.finishOn);
    resumeGoal(db, 'ja', atDay(5, 7));
    expect(adjustJourney(db, 'ja', atDay(5, 8))).not.toBeNull();
  });

  test('ordinary and fewer-words goals are never moved', () => {
    const words = addWords(120);
    const deadline = addDays(today, 6);
    saveGoal(db, 'ja', { scopes: stationScope(), deadline, minutesPerDay: 5 }, T0);
    expect(adjustJourney(db, 'ja', atDay(3, 7))).toBeNull();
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
    expect(adjustJourney(db, 'ja', atDay(3, 7))).toBeNull();
    expect(getGoal(db, 'ja')).toMatchObject({ deadline, milestoneOn: null });
  });
});

test('the preview of a journey equals the plan the saved journey follows', () => {
  addWords(120);
  const journey = startJourney();
  const goal = getGoal(db, 'ja')!;
  const again = previewGoal(db, 'ja', { ...goal, minutesPerDay: 5 }, T0);
  expect(again.dailyNew).toBe(journey.preview.dailyNew);
  expect(again.days).toEqual(journey.preview.days);
});
