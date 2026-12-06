// Goals with fewer words (C8) against a real SQLite database with the real migrations.
// Requirements (approved 2026-12-06): a goal can cover only some of its folders' words, chosen
// by the app (started words stay, then the new words that fit); it fits the learner's time,
// checked with the actual words; preview and saved goal agree; words added to the folders later
// stay outside; deleted words drop out, moved words stay in; existing whole-folder goals and
// all review history are untouched.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard, deleteCard, moveCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { gradeCard } from '@/features/study/reviewService';
import { isAppError } from '@/lib/errors';

import { getFinalCheckCards } from './finalCheckService';
import { addDays, toDayKey } from './goalPlan';
import { getGoal, getGoalProgress, goalShapesToday, saveGoal } from './goalService';
import { fewerWordsThatFit, previewGoal } from './workloadService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 4, 9, 0);
const today = toDayKey(T0);
let station: string;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  station = createFolder(db, '駅', T0).id;
});

/** `n` words in a folder, added one minute apart (the first is the oldest). */
const addWords = (n: number, folderId: string | null = station, prefix = '駅') =>
  Array.from({ length: n }, (_, i) =>
    createCard(db, { term: `${prefix}${i}`, folderId }, new Date(T0.getTime() - 60_000 * (n - i))),
  );
const ids = (cards: { id: string }[]) => cards.map((c) => c.id);
/** A goal's words are a set: compared without order. */
const sorted = (list: readonly string[] | null | undefined) => [...(list ?? [])].sort();
const stationScope = () => [{ kind: 'folder' as const, folderId: station }];
const errorCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (isAppError(e)) return e.code;
    throw e;
  }
  return 'no error';
};
const reviewRows = () =>
  sqlite
    .prepare('SELECT card_id, state, reps, stability, due FROM review_states ORDER BY card_id')
    .all();

describe('saving and reading a goal with fewer words', () => {
  test('it covers only its words; the folder still holds all of them', () => {
    const words = addWords(10);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 4)) },
      T0,
    );
    expect(sorted(getGoal(db, 'ja')!.words)).toEqual(sorted(ids(words.slice(0, 4))));
    const progress = getGoalProgress(db, 'ja', T0)!;
    expect(progress.counts.total).toBe(4);
    expect(progress.wordsInPlaces).toBe(10);
    expect(sqlite.prepare('SELECT scope FROM study_plans').get()).toEqual({ scope: 'words' });
  });

  test('a whole-folder goal is still a whole-folder goal (scope "folders", no words listed)', () => {
    addWords(5);
    saveGoal(db, 'ja', { scopes: stationScope(), deadline: addDays(today, 6) }, T0);
    expect(getGoal(db, 'ja')!.words).toBeNull();
    expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(5);
    expect(sqlite.prepare('SELECT scope FROM study_plans').get()).toEqual({ scope: 'folders' });
    expect(sqlite.prepare('SELECT count(*) AS n FROM study_plan_cards').get()).toEqual({ n: 0 });
  });

  test('an unknown scope value (edited by hand) reads as a whole-folder goal', () => {
    const words = addWords(5);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 2)) },
      T0,
    );
    sqlite.prepare("UPDATE study_plans SET scope = 'bogus'").run();
    expect(getGoal(db, 'ja')!.words).toBeNull();
    expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(5);
  });

  test('a listed word that does not exist, is deleted or is in the other language is not saved', () => {
    const [a, b] = addWords(2);
    const gone = createCard(db, { term: '消', folderId: station }, T0);
    deleteCard(db, gone.id, T0);
    const english = createCard(db, { term: 'gate', language: 'en' }, T0);
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        deadline: addDays(today, 6),
        words: [a.id, 'no-such-card', gone.id, english.id, a.id, b.id],
      },
      T0,
    );
    expect(sorted(getGoal(db, 'ja')!.words)).toEqual(sorted([a.id, b.id]));
  });

  test('no words left to save: rejected, nothing saved', () => {
    addWords(2);
    expect(
      errorCode(() =>
        saveGoal(db, 'ja', { scopes: stationScope(), deadline: addDays(today, 6), words: [] }, T0),
      ),
    ).toBe('goal/no-cards');
    expect(
      errorCode(() =>
        saveGoal(
          db,
          'ja',
          { scopes: stationScope(), deadline: addDays(today, 6), words: ['nope'] },
          T0,
        ),
      ),
    ).toBe('goal/no-cards');
    expect(getGoal(db, 'ja')).toBeNull();
  });
});

describe('changing a goal with fewer words', () => {
  test('changing only the deadline or minutes keeps its words', () => {
    const words = addWords(10);
    const chosen = ids(words.slice(0, 3));
    saveGoal(db, 'ja', { scopes: stationScope(), deadline: addDays(today, 6), words: chosen }, T0);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 9), minutesPerDay: 20 },
      T0,
    );
    expect(sorted(getGoal(db, 'ja')!.words)).toEqual(sorted(chosen));
  });

  test('changing its folders makes it a whole-folder goal again', () => {
    addWords(10);
    const food = createFolder(db, '食べ物', T0).id;
    addWords(3, food, '食');
    saveGoal(
      db,
      'ja',
      {
        scopes: stationScope(),
        deadline: addDays(today, 6),
        words: ids(addWords(1, station, '新')),
      },
      T0,
    );
    saveGoal(
      db,
      'ja',
      { scopes: [{ kind: 'folder', folderId: food }], deadline: addDays(today, 6) },
      T0,
    );
    expect(getGoal(db, 'ja')!.words).toBeNull();
    expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(3);
    expect(sqlite.prepare('SELECT count(*) AS n FROM study_plan_cards').get()).toEqual({ n: 0 });
  });

  test('asking for every word (words: null) makes it a whole-folder goal again', () => {
    const words = addWords(6);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 2)) },
      T0,
    );
    saveGoal(db, 'ja', { scopes: stationScope(), deadline: addDays(today, 6), words: null }, T0);
    expect(getGoal(db, 'ja')!.words).toBeNull();
    expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(6);
  });
});

describe('words that change after the goal is set', () => {
  test('a word added to the folder later stays outside the goal', () => {
    const words = addWords(5);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 2)) },
      T0,
    );
    createCard(db, { term: '後', folderId: station }, T0);
    const progress = getGoalProgress(db, 'ja', T0)!;
    expect(progress.counts.total).toBe(2);
    expect(progress.wordsInPlaces).toBe(6);
  });

  test('a goal word moved to another folder stays in the goal', () => {
    const words = addWords(3);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 2)) },
      T0,
    );
    moveCard(db, words[0].id, null, T0);
    expect(getGoalProgress(db, 'ja', T0)!.counts.total).toBe(2);
  });

  test('a deleted goal word drops out; when all are gone, the goal no longer shapes the day', () => {
    const words = addWords(3);
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 2)) },
      T0,
    );
    deleteCard(db, words[0].id, T0);
    let progress = getGoalProgress(db, 'ja', T0)!;
    expect(progress.counts.total).toBe(1);
    expect(progress.placesGone).toBe(false);
    deleteCard(db, words[1].id, T0);
    progress = getGoalProgress(db, 'ja', T0)!;
    expect(progress.counts.total).toBe(0);
    expect(progress.placesGone).toBe(true);
    expect(goalShapesToday(progress)).toBe(false);
  });
});

describe('the goal words drive the day', () => {
  test("today's new words come only from the goal's words, not the rest of the folder", () => {
    const words = addWords(20);
    const chosen = ids(words.slice(10, 14)); // not the oldest: the goal decides, not the folder order
    saveGoal(db, 'ja', { scopes: stationScope(), deadline: addDays(today, 1), words: chosen }, T0);
    const plan = getTodayPlan(db, 'ja', T0);
    expect(plan.goal).toBe(true);
    expect(plan.newLeft).toBeGreaterThan(0);
    expect(plan.queue.every((id) => chosen.includes(id))).toBe(true);
  });

  test("the final check covers the goal's words only", () => {
    const words = addWords(6);
    const chosen = ids(words.slice(0, 3));
    saveGoal(
      db,
      'ja',
      { scopes: stationScope(), deadline: today, words: chosen, finalCheck: true },
      T0,
    );
    const goal = getGoal(db, 'ja')!;
    expect(ids(getFinalCheckCards(db, 'ja', goal.id)).sort()).toEqual([...chosen].sort());
  });
});

describe('fewer words that fit the time', () => {
  const tight = () => ({ scopes: stationScope(), deadline: addDays(today, 6), minutesPerDay: 5 });

  test('offers a smaller goal that fits, keeping the first words; the rest stay in the folder', () => {
    const words = addWords(120);
    const fewer = fewerWordsThatFit(db, 'ja', tight(), T0)!;
    expect(fewer.newWords).toBeGreaterThan(0);
    expect(fewer.newWords).toBeLessThan(120);
    expect(fewer.words).toEqual(ids(words.slice(0, fewer.newWords)));
    expect(fewer.wordsInPlaces).toBe(120);
    expect(fewer.preview.feasibility.fits).toBe(true);
    expect(fewer.preview.total).toBe(fewer.words.length);
  });

  test('checked with the actual words: the offer fits, one more word would not', () => {
    const words = addWords(120);
    const fewer = fewerWordsThatFit(db, 'ja', tight(), T0)!;
    const oneMore = ids(words.slice(0, fewer.newWords + 1));
    expect(previewGoal(db, 'ja', { ...tight(), words: oneMore }, T0).feasibility.fits).toBe(false);
  });

  test('what was previewed is what is saved: same words, same daily number, and it fits', () => {
    addWords(120);
    const fewer = fewerWordsThatFit(db, 'ja', tight(), T0)!;
    saveGoal(db, 'ja', { ...tight(), words: fewer.words }, T0);
    const progress = getGoalProgress(db, 'ja', T0)!;
    expect(sorted(getGoal(db, 'ja')!.words)).toEqual(sorted(fewer.words));
    expect(progress.counts.total).toBe(fewer.preview.total);
    expect(progress.plan.dailyNew).toBe(fewer.preview.dailyNew);
  });

  test('started words stay in the smaller goal, on top of the new words that fit', () => {
    const words = addWords(120);
    const started = words.slice(100, 105); // studied before, added late
    for (const w of started) gradeCard(db, w.id, 'good', new Date(T0.getTime() - 86_400_000 * 3));
    const fewer = fewerWordsThatFit(db, 'ja', tight(), T0)!;
    expect(fewer.words.slice(0, 5)).toEqual(ids(started));
    expect(fewer.words).toHaveLength(5 + fewer.newWords);
    expect(fewer.preview.feasibility.fits).toBe(true);
  });

  test('nothing to offer when the goal already fits, or no minutes were given', () => {
    addWords(10);
    expect(fewerWordsThatFit(db, 'ja', { ...tight(), minutesPerDay: 60 }, T0)).toBeNull();
    expect(fewerWordsThatFit(db, 'ja', { ...tight(), minutesPerDay: null }, T0)).toBeNull();
  });

  test('nothing to offer when even one new word would not fit (reviews fill the time)', () => {
    const old = addWords(300, null, '古');
    for (const w of old) gradeCard(db, w.id, 'again', new Date(T0.getTime() - 86_400_000 * 2));
    addWords(30);
    expect(fewerWordsThatFit(db, 'ja', { ...tight(), minutesPerDay: 1 }, T0)).toBeNull();
  });

  test('looking for fewer words saves nothing and changes no progress', () => {
    const words = addWords(120);
    gradeCard(db, words[0].id, 'good', T0);
    const before = reviewRows();
    fewerWordsThatFit(db, 'ja', tight(), T0);
    expect(getGoal(db, 'ja')).toBeNull();
    expect(reviewRows()).toEqual(before);
  });
});

test('saving, changing and ending a goal with fewer words never changes review progress', () => {
  const words = addWords(8);
  gradeCard(db, words[0].id, 'good', T0);
  gradeCard(db, words[5].id, 'hard', T0);
  const before = reviewRows();
  saveGoal(
    db,
    'ja',
    { scopes: stationScope(), deadline: addDays(today, 6), words: ids(words.slice(0, 3)) },
    T0,
  );
  saveGoal(db, 'ja', { scopes: stationScope(), deadline: addDays(today, 6), words: null }, T0);
  expect(reviewRows()).toEqual(before);
  expect(sqlite.prepare('SELECT count(*) AS n FROM cards WHERE deleted_at IS NULL').get()).toEqual({
    n: 8,
  });
});
