// The memorization service (M2) against a real SQLite database. Requirements: the goal's words
// are the simulated ones (started with their own progress, the rest new); every other started
// card of the language shares the day (not other languages, not deleted cards); calibration
// comes from the learner's own answers; results are reused; a check can be cancelled.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { gradeCard } from '@/features/study/reviewService';

import { createForecastCache } from './forecastCache';
import { addDays, toDayKey } from './goalPlan';
import { ForecastCancelled } from './memorization';
import {
  checkGoalDeadline,
  forecastGoalMemorization,
  goalOutlook,
  memorizationInput,
  memorizationPlan,
} from './memorizationService';

let db: Db;
const T0 = new Date(2026, 11, 7, 9, 0);
const today = toDayKey(T0);
const atDay = (n: number, hour = 9) => new Date(2026, 11, 7 + n, hour, 0);

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
});

const addCards = (n: number, folderId: string | null = null, language: 'ja' | 'en' = 'ja') =>
  Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `語${language}${folderId ?? ''}${i}`, folderId, language }, atDay(-40)),
  );

test("the goal's started words keep their progress; the rest are new", () => {
  const station = createFolder(db, '駅', T0);
  const words = addCards(5, station.id);
  gradeCard(db, words[0].id, 'good', atDay(-3));
  gradeCard(db, words[1].id, 'again', atDay(-2));
  const input = memorizationInput(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], minutesPerDay: 10 },
    T0,
  );
  expect(input.goalStarted).toHaveLength(2);
  expect(input.goalNotStarted).toBe(3);
  expect(input.minutesPerDay).toBe(10);
});

test('other started cards of the language share the day; other languages and deleted cards do not', () => {
  const station = createFolder(db, '駅', T0);
  addCards(3, station.id);
  const goal = { scopes: [{ kind: 'folder' as const, folderId: station.id }], minutesPerDay: 10 };
  const none = memorizationInput(db, 'ja', goal, T0);
  expect(none.otherAnswers.every((a) => a === 0)).toBe(true);
  expect(none.otherOverdue).toBe(0);

  const [english] = addCards(1, null, 'en');
  const [deleted] = addCards(1, null);
  gradeCard(db, english.id, 'good', atDay(-10));
  gradeCard(db, deleted.id, 'good', atDay(-10));
  deleteCard(db, deleted.id, atDay(-5));
  const still = memorizationInput(db, 'ja', goal, T0);
  expect(still.otherOverdue).toBe(0);
  expect(still.otherAnswers.every((a) => a === 0)).toBe(true);

  const [outside] = addCards(1, null);
  gradeCard(db, outside.id, 'good', atDay(-10)); // its next step is overdue
  const withOutside = memorizationInput(db, 'ja', goal, T0);
  expect(withOutside.otherOverdue).toBeGreaterThan(0);
  expect(withOutside.goalStarted).toHaveLength(0);
});

test("today's answers so far count against today's time", () => {
  const words = addCards(4);
  gradeCard(db, words[0].id, 'good', atDay(0, 8));
  gradeCard(db, words[1].id, 'good', atDay(-1, 8));
  const input = memorizationInput(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], minutesPerDay: 10 },
    T0,
  );
  expect(input.answeredToday).toBe(1);
});

test('with few answers, recall is as FSRS predicts (no calibration)', () => {
  const words = addCards(3);
  for (const w of words) gradeCard(db, w.id, 'good', atDay(-5));
  const input = memorizationInput(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], minutesPerDay: 10 },
    T0,
  );
  expect(input.recallOdds).toBe(1);
});

test('a learner who keeps forgetting reviewed words is calibrated below FSRS', () => {
  // 40 words learned, then each reviewed after it became due and forgotten every time.
  const words = addCards(40);
  for (const w of words) {
    gradeCard(db, w.id, 'good', atDay(-60));
    gradeCard(db, w.id, 'good', atDay(-59));
    gradeCard(db, w.id, 'good', atDay(-55));
    gradeCard(db, w.id, 'again', atDay(-30));
  }
  const input = memorizationInput(
    db,
    'ja',
    { scopes: [{ kind: 'library' }], minutesPerDay: 10 },
    T0,
  );
  expect(input.recallOdds!).toBeLessThan(1);
});

test('the same goal on the same day is simulated once; studying makes a new forecast', async () => {
  const words = addCards(20);
  const cache = createForecastCache();
  const goal = { scopes: [{ kind: 'library' as const }], minutesPerDay: 10 };
  const first = await forecastGoalMemorization(db, 'ja', goal, { now: T0, cache });
  const again = await forecastGoalMemorization(db, 'ja', goal, { now: atDay(0, 15), cache });
  expect(again).toBe(first);
  expect(cache.simulations()).toBe(1);
  gradeCard(db, words[0].id, 'good', atDay(0, 16));
  await forecastGoalMemorization(db, 'ja', goal, { now: atDay(0, 17), cache });
  expect(cache.simulations()).toBe(2);
});

test('a deadline check reads the goal and can be cancelled', async () => {
  addCards(20);
  const goal = {
    scopes: [{ kind: 'library' as const }],
    minutesPerDay: 15,
    deadline: addDays(today, 6),
  };
  const check = await checkGoalDeadline(db, 'ja', goal, 0.9, {
    now: T0,
    cache: createForecastCache(),
  });
  // A week is too short to memorize new words.
  expect(check.estimable && check.likelihood).toBe('unlikely');
  const controller = new AbortController();
  controller.abort();
  await expect(
    checkGoalDeadline(db, 'ja', goal, 0.9, {
      now: T0,
      cache: createForecastCache(),
      signal: controller.signal,
    }),
  ).rejects.toBeInstanceOf(ForecastCancelled);
});

describe('the outlook for a goal (M3)', () => {
  const library = [{ kind: 'library' as const }];

  test('without a deadline: when the words will likely be memorized, and nothing about a day', async () => {
    addCards(20);
    const outlook = await goalOutlook(
      db,
      'ja',
      { scopes: library, minutesPerDay: 15, deadline: null },
      0.9,
      { now: T0, cache: createForecastCache() },
    );
    expect(outlook).toMatchObject({ target: 0.9, totalWords: 20, targetWords: 18, deadline: null });
    expect(outlook.period.kind).toBe('range');
    // 20 new words at 15 minutes a day: memory takes weeks to establish, not days.
    if (outlook.period.kind === 'range') {
      expect(outlook.period.likely > addDays(today, 14)).toBe(true);
    }
    expect(outlook.firstLearning).not.toBeNull();
  });

  test("a learner who hasn't reviewed yet is told it gets more accurate", async () => {
    addCards(10);
    const outlook = await goalOutlook(
      db,
      'ja',
      { scopes: library, minutesPerDay: 15, deadline: null },
      0.9,
      { now: T0, cache: createForecastCache() },
    );
    expect(outlook.notes).toContain('newLearner');
  });

  test("the goal's own target decides the words and the caveat", async () => {
    addCards(20);
    const outlook = await goalOutlook(
      db,
      'ja',
      { scopes: library, minutesPerDay: 15, deadline: null },
      0.95,
      { now: T0, cache: createForecastCache() },
    );
    expect(outlook).toMatchObject({ target: 0.95, targetWords: 19 });
    expect(outlook.notes).toContain('highTarget');
  });

  test('a deadline too soon is unlikely, says why and offers alternatives', async () => {
    addCards(20);
    const outlook = await goalOutlook(
      db,
      'ja',
      { scopes: library, minutesPerDay: 15, deadline: addDays(today, 6) },
      0.9,
      { now: T0, cache: createForecastCache() },
    );
    const deadline = outlook.deadline;
    expect(deadline).toMatchObject({ day: addDays(today, 6), estimable: true });
    if (!deadline?.estimable) throw new Error('expected an estimate');
    expect(deadline.likelihood).toBe('unlikely');
    // A week: memory needs more days, which more minutes can't give.
    expect(deadline.reason).toBe('consolidation');
    expect(deadline.alternatives.map((a) => a.kind)).toContain('laterDay');
    expect(deadline.alternatives.map((a) => a.kind)).not.toContain('moreMinutes');
  });

  test('a deadline already past is not judged', async () => {
    addCards(5);
    const outlook = await goalOutlook(
      db,
      'ja',
      { scopes: library, minutesPerDay: 15, deadline: addDays(today, -1) },
      0.9,
      { now: T0, cache: createForecastCache() },
    );
    expect(outlook.deadline).toBeNull();
  });

  test('a deadline today is still judged', async () => {
    addCards(5);
    const outlook = await goalOutlook(
      db,
      'ja',
      { scopes: library, minutesPerDay: 15, deadline: today },
      0.9,
      { now: T0, cache: createForecastCache() },
    );
    expect(outlook.deadline).toMatchObject({ day: today, estimable: true });
  });

  test('it can be cancelled', async () => {
    addCards(10);
    const controller = new AbortController();
    controller.abort();
    await expect(
      goalOutlook(db, 'ja', { scopes: library, minutesPerDay: 15, deadline: null }, 0.9, {
        now: T0,
        cache: createForecastCache(),
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(ForecastCancelled);
  });
});

test('a plan for a folder of words: a recommended time and a date, nothing about deadlines', async () => {
  const station = createFolder(db, '駅', T0);
  addCards(20, station.id);
  const cache = createForecastCache();
  const words = { scopes: [{ kind: 'folder' as const, folderId: station.id }] };
  const plan = await memorizationPlan(db, 'ja', { ...words, minutesPerDay: null }, 0.9, {
    now: T0,
    cache,
  });
  expect(plan.totalWords).toBe(20);
  expect(plan.minutes).toBe(plan.recommendedMinutes);
  expect(plan.reached).not.toBeNull();
  expect(plan.earliest!.likely <= plan.reached!.likely).toBe(true);
  expect(plan.deadline).toBeNull();
  // No answers yet: FSRS's own memory, an efficient time.
  expect(plan.recommendation).toBe('efficient');

  // With the learner's deadline: checked at the plan's time.
  const withDay = await memorizationPlan(
    db,
    'ja',
    { ...words, minutesPerDay: null, deadline: addDays(today, 90) },
    0.9,
    { now: T0, cache },
  );
  expect(withDay.deadline?.deadline).toBe(addDays(today, 90));
  expect(withDay.deadline?.beforeEarliest).toBe(false);
});

test("a saved deadline goal's outlook simulates its own rule (what Today runs), not a new choice", async () => {
  const station = createFolder(db, '駅', T0);
  addCards(30, station.id);
  const goal = {
    scopes: [{ kind: 'folder' as const, folderId: station.id }],
    minutesPerDay: 30,
    deadline: addDays(today, 30),
  };
  // Saved with a spread ending on day 12: every word started in the last days before it (an
  // even share a day, ample time). None the check would choose ends there: as soon as they fit
  // (day 0–1), halfway (day 14), four fifths (day 23).
  const saved = await goalOutlook(
    db,
    'ja',
    { ...goal, newWords: { kind: 'by', lastNewDay: addDays(today, 12) } },
    0.9,
    { now: T0, cache: createForecastCache() },
  );
  const { likely } = saved.firstLearning!;
  expect(likely >= addDays(today, 10) && likely <= addDays(today, 12)).toBe(true);
});
