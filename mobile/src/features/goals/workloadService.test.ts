// Phase 7B P3: the workload forecast against a real SQLite database. Requirements: it uses
// the goal's cards for new cards, every started card of the language (not other languages,
// not deleted cards) for reviews, the learner's pace from history, and the memory target.
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setMemoryTarget } from '@/features/settings/settingsService';
import { gradeCard } from '@/features/study/reviewService';

import { addDays, toDayKey } from './goalPlan';
import { pauseGoal, saveGoal } from './goalService';
import { DEFAULT_PACE } from './workload';
import { forecastGoal, getGoalWorkload } from './workloadService';

let db: Db;
const T0 = new Date(2026, 11, 4, 9, 0);
const today = toDayKey(T0);
const atDay = (n: number, hour = 9, second = 0) => new Date(2026, 11, 4 + n, hour, 0, second);

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
});

const addCards = (n: number, folderId: string | null = null, language: 'ja' | 'en' = 'ja') =>
  Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `語${language}${i}`, folderId, language }, atDay(-20)),
  );
const sum = (days: { reviews: number }[]) => days.reduce((s, d) => s + d.reviews, 0);

test('without an active goal there is no forecast', () => {
  addCards(5);
  expect(getGoalWorkload(db, 'ja', T0)).toBeNull();
  saveGoal(db, 'ja', { scopes: [{ kind: 'library' }], deadline: addDays(today, 6) }, T0);
  expect(getGoalWorkload(db, 'ja', T0)!.days).toHaveLength(7);
  pauseGoal(db, 'ja', T0);
  expect(getGoalWorkload(db, 'ja', T0)).toBeNull();
});

test("new cards come from the goal's places only", () => {
  const station = createFolder(db, '駅', T0);
  addCards(12, station.id);
  addCards(30, null);
  const forecast = forecastGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 6) },
    T0,
  );
  expect(forecast.days.reduce((s, d) => s + d.newCards, 0)).toBe(12);
});

test('reviews include started cards outside the goal, but not other languages or deleted cards', () => {
  const station = createFolder(db, '駅', T0);
  addCards(3, station.id);
  const [outside, deleted] = addCards(2, null);
  const [english] = addCards(1, null, 'en');
  for (const card of [outside, deleted, english]) gradeCard(db, card.id, 'good', atDay(-10));
  deleteCard(db, deleted.id, atDay(-5));

  const forecast = forecastGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station.id }], deadline: addDays(today, 0) },
    T0,
  );
  // Only `outside` counts (overdue since its learning step 10 days ago): one catch-up review.
  expect(forecast.overdue.reviews).toBe(1);
});

test("the pace comes from this learner's recent answers, and old answers are ignored", () => {
  // 25 first answers 5 s apart yesterday; each card's next learning step is overdue today.
  const cards = addCards(25);
  cards.forEach((card, i) => gradeCard(db, card.id, 'good', atDay(-1, 9, i * 5)));
  const library = [{ kind: 'library' as const }];

  const fast = forecastGoal(db, 'ja', { scopes: library, deadline: today }, T0).overdue;
  expect(fast).toEqual({ reviews: 25, answers: 25, minutes: 3 }); // 25 × 5 s

  // 40 days later those answers are older than 30 days: the default 8 s is used.
  const later = forecastGoal(
    db,
    'ja',
    { scopes: library, deadline: addDays(today, 40) },
    atDay(40),
  ).overdue;
  expect(later).toEqual({ reviews: 25, answers: 25, minutes: 4 }); // 25 × 8 s
  expect(DEFAULT_PACE.secondsPerAnswer).toBe(8);
});

test('the memory target changes the forecast', () => {
  addCards(40);
  const goal = { scopes: [{ kind: 'library' as const }], deadline: addDays(today, 29) };
  const standard = sum(forecastGoal(db, 'ja', goal, T0).days);
  setMemoryTarget(db, 'high');
  expect(sum(forecastGoal(db, 'ja', goal, T0).days)).toBeGreaterThan(standard);
});
