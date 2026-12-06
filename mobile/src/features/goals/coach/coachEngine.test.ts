// Study Coach C3: the coach's numbers come from the real planning engine and database (no AI).
// Requirements: personal numbers (cards, learned, due today) per library and chosen places; the
// plan's daily share, busiest day and fit are the goal preview's own; places with no cards are
// not offered; names show folder paths.
import { eq } from 'drizzle-orm';

import { cards, reviewStates } from '@/db/schema';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { gradeCard } from '@/features/study/reviewService';

import { addDays, toDayKey } from '../goalPlan';
import { previewGoal } from '../workloadService';
import { createCoachEngine } from './coachEngine';

let db: Db;
const NOW = new Date(2026, 11, 5, 9, 0); // Sat 5 Dec 2026
const today = toDayKey(NOW);
const DAY = 86_400_000;
let station: string;
let food: string;
let empty: string;

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  const travel = createFolder(db, 'Travel', NOW);
  station = createFolder(db, '駅', NOW, 'ja', travel.id).id;
  food = createFolder(db, '食べ物', NOW, 'ja', travel.id).id;
  empty = createFolder(db, '空', NOW).id;
  const stationCards = Array.from({ length: 10 }, (_, i) =>
    createCard(db, { term: `駅${i}`, folderId: station }, NOW),
  );
  for (let i = 0; i < 6; i++) createCard(db, { term: `食${i}`, folderId: food }, NOW);
  for (let i = 0; i < 2; i++) createCard(db, { term: `受${i}` }, NOW);
  // 3 station cards studied before: 2 due today (Again 2 days ago), 1 learned and not due.
  gradeCard(db, stationCards[0].id, 'again', new Date(NOW.getTime() - 2 * DAY));
  gradeCard(db, stationCards[1].id, 'again', new Date(NOW.getTime() - 2 * DAY));
  for (let i = 0; i < 4; i++)
    gradeCard(
      db,
      stationCards[2].id,
      'easy',
      new Date(NOW.getTime() - (40 - i) * DAY + i * 5 * DAY),
    );
});

const engine = () =>
  createCoachEngine(db, 'ja', NOW, { allCards: 'All cards', inbox: 'Inbox', separator: ', ' });

test('the library: all cards, how many with memory established, how many due today', () => {
  const { library } = engine().factsOf({ finalCheck: false });
  expect(library.total).toBe(18);
  expect(library.dueToday).toBe(2);
  expect(library.established).toBe(1);
});

test('due today means due before midnight tonight: a card due at midnight waits for tomorrow', () => {
  const learned = db.select().from(cards).where(eq(cards.term, '駅2')).get()!;
  const setDue = (d: Date) =>
    db.update(reviewStates).set({ due: d }).where(eq(reviewStates.cardId, learned.id)).run();
  setDue(new Date(2026, 11, 6, 0, 0)); // the very start of tomorrow
  expect(engine().factsOf({ finalCheck: false }).library.dueToday).toBe(2);
  setDue(new Date(2026, 11, 5, 23, 59)); // still tonight
  expect(engine().factsOf({ finalCheck: false }).library.dueToday).toBe(3);
});

test('places offered: only those with cards, with paths and counts and new cards', () => {
  const places = engine().places;
  // In the library's own folder order; the picker sorts them by new cards.
  expect(places.map((p) => [p.name, p.cards, p.notStarted]).sort()).toEqual(
    [
      ['All cards', 18, 15],
      ['Inbox', 2, 2],
      ['Travel', 16, 13],
      ['Travel / 駅', 10, 7],
      ['Travel / 食べ物', 6, 6],
    ].sort(),
  );
  expect(places.some((p) => p.id === empty)).toBe(false);
});

test('chosen places: their names together, total, not started and due today', () => {
  const { places } = engine().factsOf({ placeIds: [station, food], finalCheck: false });
  expect(places).toEqual({
    name: 'Travel / 駅, Travel / 食べ物',
    total: 16,
    notStarted: 13,
    dueToday: 2,
  });
});

test("the plan facts are the goal preview's own numbers", () => {
  const deadline = addDays(today, 6);
  const facts = engine().factsOf({ placeIds: [station], deadline, minutes: 10, finalCheck: false });
  const preview = previewGoal(
    db,
    'ja',
    { scopes: [{ kind: 'folder', folderId: station }], deadline, minutesPerDay: 10 },
    NOW,
  );
  expect(facts.plan).toMatchObject({
    days: 7,
    dailyNew: preview.dailyNew,
    busiestMinutes: preview.busiestMinutes,
    overdueReviews: preview.overdue.reviews,
    fits: preview.feasibility.fits,
    todayNew: preview.days[0].newCards,
    todayMinutes: preview.days[0].minutes + preview.overdue.minutes,
  });
});

test('a goal that does not fit gives what would: more minutes, or every word in two steps', () => {
  const facts = engine().factsOf({
    placeIds: [station, food],
    deadline: today,
    minutes: 1,
    finalCheck: false,
  });
  expect(facts.plan!.fits).toBe(false);
  expect(facts.plan!.minutesNeeded).toBeGreaterThan(1);
  expect(facts.plan!.journey!.finishOn! > today).toBe(true);
  expect(facts.plan!.reviewsFill).toBe(false); // new words fit once spread out
});

test('reviews of started words alone fill the time: said, and the journey catches up first', () => {
  // 60 words answered just now: their reviews come back within the plan, more than 1 min a day.
  const busy = createFolder(db, '忙', NOW).id;
  for (let i = 0; i < 60; i++) {
    const card = createCard(db, { term: `忙${i}`, folderId: busy }, NOW);
    gradeCard(db, card.id, 'again', NOW);
  }
  const facts = engine().factsOf({
    placeIds: [station, food],
    deadline: addDays(today, 13),
    minutes: 1,
    finalCheck: false,
  });
  expect(facts.plan!.fits).toBe(false);
  expect(facts.plan!.reviewsFill).toBe(true);
  // Still a way forward (adaptive pacing): reviews first, the words once there is room.
  expect(facts.plan!.journey!.words).toHaveLength(16);
});

test('no plan until places and a deadline are known', () => {
  const e = engine();
  expect(e.factsOf({ placeIds: [station], finalCheck: false }).plan).toBeNull();
  expect(e.planOf({ deadline: today, finalCheck: false })).toBeNull();
});

test('the plan card: totals over the days, and the review-only days at the end', () => {
  const plan = engine().planOf({
    placeIds: [food],
    deadline: addDays(today, 9),
    minutes: null,
    finalCheck: false,
  })!;
  expect(plan.days).toBe(10);
  expect(plan.preview.days).toHaveLength(10);
  expect(plan.totalNew).toBe(6); // every new card of 食べ物, once
  expect(plan.reviewOnlyDays).toBeGreaterThanOrEqual(2); // the last fifth (2 of 10 days)
  expect(plan.preview.days.slice(-plan.reviewOnlyDays).every((d) => d.newCards === 0)).toBe(true);
  expect(plan.totalReviews).toBe(
    plan.preview.days.reduce((s, d) => s + d.reviews, 0) + plan.preview.overdue.reviews,
  );
});

test('the same answers are worked out once', () => {
  const e = engine();
  const answers = {
    placeIds: [station],
    deadline: addDays(today, 6),
    minutes: 10,
    finalCheck: false,
  };
  expect(e.planOf(answers)!.preview).toBe(e.planOf({ ...answers })!.preview);
});

test("a chosen journey is planned to its finish with exactly its words, not the folder's words now", () => {
  const e = engine();
  const tight = { placeIds: [station, food], deadline: today, minutes: 1, finalCheck: false };
  const journey = e.factsOf(tight).plan!.journey!;
  expect(journey.words).toHaveLength(16);
  // A word added to the folder after the journey was offered stays outside it.
  createCard(db, { term: '後', folderId: station }, NOW);
  const chosen = { ...tight, journey };
  const plan = e.planOf(chosen)!;
  expect(plan.words).toBe(16);
  expect(plan.journey).toEqual({
    milestoneOn: today,
    milestoneWords: journey.milestoneWords,
    finishOn: journey.finishOn,
  });
  expect(plan.days).toBe(Math.round((Date.parse(journey.finishOn!) - Date.parse(today)) / DAY) + 1);
  expect(e.factsOf(chosen).plan!.fits).toBe(true);
});

describe('a deadline recommended for a daily time (C11)', () => {
  const fitsBy = (placeIds: string[], deadline: string, minutes: number) =>
    previewGoal(
      db,
      'ja',
      {
        scopes: placeIds.map((folderId) => ({ kind: 'folder' as const, folderId })),
        words: null,
        deadline,
        minutesPerDay: minutes,
      },
      NOW,
    ).feasibility.fits;
  const suggest = (placeIds: string[], minutes: number | null) =>
    engine().factsOf({ placeIds, minutes, finalCheck: false }).suggestedDeadline;
  const PRESET_DAYS = [7, 14, 30];

  test('the first usual choice (1 week, 2 weeks, 1 month) that fits the minutes', () => {
    for (const minutes of [1, 2, 3, 5, 15]) {
      const suggested = suggest([station, food], minutes);
      const presets = PRESET_DAYS.map((d) => addDays(today, d - 1));
      const firstFit = presets.find((day) => fitsBy([station, food], day, minutes));
      if (firstFit) expect(suggested).toBe(firstFit);
    }
    // At 15 min a day, a week is enough for 16 words.
    expect(suggest([station, food], 15)).toBe(addDays(today, 6));
  });

  test('beyond a month: the earliest day that fits (it fits; the day before does not)', () => {
    const many = createFolder(db, '多', NOW).id;
    for (let i = 0; i < 150; i++) createCard(db, { term: `多${i}`, folderId: many }, NOW);
    const suggested = suggest([many], 2)!;
    expect(suggested > addDays(today, 29)).toBe(true);
    expect(fitsBy([many], suggested, 2)).toBe(true);
    expect(fitsBy([many], addDays(suggested, -1), 2)).toBe(false);
  });

  test('no day within a year fits (reviews alone fill the time): null, nothing invented', () => {
    const busy = createFolder(db, '忙', NOW).id;
    for (let i = 0; i < 60; i++) {
      const card = createCard(db, { term: `忙${i}`, folderId: busy }, NOW);
      gradeCard(db, card.id, 'again', NOW);
    }
    expect(suggest([station, food], 1)).toBeNull();
  });

  test('only worked out without a deadline and with a number of minutes', () => {
    const e = engine();
    expect(
      e.factsOf({ placeIds: [station], deadline: today, minutes: 15, finalCheck: false })
        .suggestedDeadline,
    ).toBeUndefined();
    expect(suggest([station], null)).toBeUndefined();
    expect(e.factsOf({ placeIds: [station], finalCheck: false }).suggestedDeadline).toBeUndefined();
    expect(suggest([empty], 15)).toBeUndefined();
  });
});
