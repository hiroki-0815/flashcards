// One scheduling strategy (P3, an architectural invariant): a saved goal runs, through Today,
// the strategy its forecast simulated and the learner approved, through the same code. Against
// a real SQLite database with the real migrations, engine and Today. Requirements
// (docs/development-plan.md, P3; the approval of 2026-12-08):
// - each day, Today's new words for a goal that follows the forecast are the forecast's own
//   first day from that day's state (in every run: decided before any answer), for a flexible
//   goal (own pace) and for a deadline goal saved with its checked rule (a spread, or own pace);
// - Today puts that goal's reviews first, as simulated, and brings no reviews forward (top-ups
//   aren't simulated);
// - a deadline goal keeps its checked rule through edits that keep its day and words; goals
//   saved before keep their own rule;
// - a journey becomes, when next edited, a deadline goal keeping its chosen day (while still
//   ahead) or a flexible goal, with the same words and all progress.
import type { DatabaseSync } from 'node:sqlite';

import {
  createTestDb,
  createTestDrizzle,
  drizzleFor,
  readJournal,
  upgradeTestDb,
} from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { getTodayPlan } from '@/features/study/dailyPlanService';
import { gradeCard } from '@/features/study/reviewService';
import { listCardsWithProgress } from '@/features/study/studyQueueRepository';

import { addDays, toDayKey } from './goalPlan';
import {
  deadlineOnEdit,
  getGoal,
  getGoalProgress,
  newWordRuleOf,
  saveGoal,
  type GoalInput,
} from './goalService';
import { forecastMemorization, todayNewWords, type NewWordRule } from './memorization';
import { checkGoalDeadline, memorizationInput } from './memorizationService';
import { getTopUpCardIds } from './topUpService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 7, 9, 0);
const today = toDayKey(T0);
const atDay = (n: number, hour = 9, minute = 0) => new Date(2026, 11, 7 + n, hour, minute);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

function folderOf(words: number) {
  const folder = createFolder(db, '駅', T0);
  for (let i = 0; i < words; i++) {
    createCard(db, { term: `語${i}`, folderId: folder.id, language: 'ja' }, atDay(-30));
  }
  return [{ kind: 'folder' as const, folderId: folder.id }];
}

/**
 * Replays `days` days: each morning, the forecast's first day from the database as it is, then
 * Today, then every card Today lists answered (the first answer of each forgotten word "Again",
 * so lapses and relearning happen too). Returns what each day compared.
 */
function replay(days: number) {
  const seen: { day: number; forecast: number; today: number; runs: number[] }[] = [];
  const forgot = new Set<string>();
  for (let d = 0; d < days; d++) {
    const now = atDay(d);
    const goal = getGoal(db, 'ja')!;
    const rule = newWordRuleOf(goal)!;
    const input = memorizationInput(
      db,
      'ja',
      { scopes: goal.scopes, words: goal.words, minutesPerDay: goal.minutesPerDay },
      now,
      rule,
    );
    const fresh = todayNewWords(input);
    const runs = forecastMemorization({ ...input, horizon: 1 }).runs.map((r) => r.newWords[0]);
    const plan = getTodayPlan(db, 'ja', now);
    const progress = getGoalProgress(db, 'ja', now)!;
    seen.push({ day: d, forecast: fresh, today: progress.plan.dailyNew, runs });
    expect(plan.newLeft).toBe(progress.plan.dailyNew - progress.counts.startedToday);
    plan.queue.forEach((id, k) => {
      const again = !forgot.has(id) && (id.charCodeAt(0) + d) % 7 === 0;
      if (again) forgot.add(id);
      gradeCard(db, id, again ? 'again' : 'good', atDay(d, 9, 1 + k));
    });
  }
  return seen;
}

function expectTodayRunsTheForecast(seen: ReturnType<typeof replay>) {
  for (const { day, forecast, today: asked, runs } of seen) {
    // The same number, and the simulation's own first day in every run.
    expect({ day, asked }).toEqual({ day, asked: forecast });
    expect(runs.every((n) => n === forecast)).toBe(true);
  }
  // Something was actually started (a test that could never fail is worthless).
  expect(seen.some((s) => s.today > 0)).toBe(true);
}

describe("each day, Today's new words are the forecast's first day", () => {
  test('a flexible goal (own pace), sharing the day with the rest of the library', () => {
    // Other words studied before, some overdue: their reviews take part of each day.
    const other = createFolder(db, '天気', T0);
    for (let i = 0; i < 30; i++) {
      const card = createCard(
        db,
        { term: `外${i}`, folderId: other.id, language: 'ja' },
        atDay(-30),
      );
      gradeCard(db, card.id, 'good', atDay(-6 + (i % 5)));
    }
    const scopes = folderOf(40);
    saveGoal(
      db,
      'ja',
      { scopes, deadline: null, adaptive: true, milestoneOn: null, minutesPerDay: 5 },
      T0,
    );
    expectTodayRunsTheForecast(replay(14));
  });

  test('a deadline goal saved with a spread: an even share a day to its last day, reviews first', () => {
    // 10 minutes: reviews (and relearning forgotten words) come first, new words in the time
    // left: a day may start fewer than its share.
    const scopes = folderOf(40);
    const rule: NewWordRule = { kind: 'by', lastNewDay: addDays(today, 7) };
    const input = { scopes, deadline: addDays(today, 20), minutesPerDay: 10, newWords: rule };
    saveGoal(db, 'ja', input, T0);
    expectTodayRunsTheForecast(replay(14));
  });

  test('with time to spare, a spread starts every word by its last day: 5 a day for 8 days', async () => {
    const scopes = folderOf(40);
    const rule: NewWordRule = { kind: 'by', lastNewDay: addDays(today, 7) };
    saveGoal(
      db,
      'ja',
      { scopes, deadline: addDays(today, 20), minutesPerDay: 60, newWords: rule },
      T0,
    );
    const seen = replay(10);
    expectTodayRunsTheForecast(seen);
    expect(seen.map((s) => s.today)).toEqual([5, 5, 5, 5, 5, 5, 5, 5, 0, 0]);
  });

  test('a deadline goal saved with own pace', () => {
    const scopes = folderOf(40);
    saveGoal(
      db,
      'ja',
      { scopes, deadline: addDays(today, 20), minutesPerDay: 5, newWords: { kind: 'ownPace' } },
      T0,
    );
    expectTodayRunsTheForecast(replay(10));
  });

  test('the rule the deadline check chose is what is saved and run', async () => {
    const scopes = folderOf(30);
    const goal = { scopes, minutesPerDay: 10, deadline: addDays(today, 30) };
    const check = await checkGoalDeadline(db, 'ja', goal, 0.9, { now: T0 });
    if (!check.estimable) throw new Error('expected an estimable check');
    saveGoal(db, 'ja', { ...goal, newWords: check.newWords }, T0);
    expect(getGoal(db, 'ja')!.newWords).toEqual(check.newWords);
    expectTodayRunsTheForecast(replay(6));
  });

  test("a day's new words stay put once worked out, as the day goes on", () => {
    const scopes = folderOf(40);
    const rule: NewWordRule = { kind: 'by', lastNewDay: addDays(today, 3) };
    saveGoal(
      db,
      'ja',
      { scopes, deadline: addDays(today, 20), minutesPerDay: 10, newWords: rule },
      T0,
    );
    const first = getTodayPlan(db, 'ja', atDay(0, 9));
    const asked = getGoalProgress(db, 'ja', atDay(0, 9))!.plan.dailyNew;
    gradeCard(db, first.queue[0], 'good', atDay(0, 9, 5));
    getTodayPlan(db, 'ja', atDay(0, 18));
    expect(getGoalProgress(db, 'ja', atDay(0, 18))!.plan.dailyNew).toBe(asked);
  });
});

describe('Today runs it as simulated', () => {
  test("a goal with its checked rule brings no reviews forward before the deadline (they aren't simulated)", () => {
    const scopes = folderOf(10);
    // Every word weak by a deadline tomorrow and not due again before it (as in the top-up
    // tests: last answered 20 days ago with a stability of 3 days, due in 10).
    for (const { card } of listCardsWithProgress(db, 'ja', undefined)) {
      gradeCard(db, card.id, 'good', atDay(-30));
      sqlite
        .prepare(
          'UPDATE review_states SET state = 2, stability = 3, last_review = ?, due = ? WHERE card_id = ?',
        )
        .run(atDay(-20).getTime(), atDay(10).getTime(), card.id);
    }
    const input: GoalInput = { scopes, deadline: addDays(today, 1), minutesPerDay: 30 };
    // A goal saved before P3 brings them forward (so this test can fail)…
    saveGoal(db, 'ja', input, T0);
    expect(getTopUpCardIds(db, 'ja', T0).length).toBeGreaterThan(0);
    // …a goal with its checked rule doesn't.
    saveGoal(db, 'ja', { ...input, newWords: { kind: 'ownPace' } }, T0);
    expect(getTopUpCardIds(db, 'ja', T0)).toEqual([]);
  });
});

describe('Today puts reviews first for every goal that follows the forecast', () => {
  test('a deadline goal with its rule lists the same reviews as a flexible goal at the same time', () => {
    // Every goal word studied long ago and overdue (nothing new to start): only reviews, more
    // than 5 minutes hold, in the forecast's costs.
    const scopes = folderOf(60);
    for (const { card } of listCardsWithProgress(db, 'ja', undefined)) {
      gradeCard(db, card.id, 'good', atDay(-40));
      gradeCard(db, card.id, 'good', atDay(-40, 9, 20));
    }
    const now = atDay(0, 8);
    saveGoal(
      db,
      'ja',
      { scopes, deadline: null, adaptive: true, milestoneOn: null, minutesPerDay: 5 },
      T0,
    );
    const flexible = getTodayPlan(db, 'ja', now);
    saveGoal(
      db,
      'ja',
      {
        scopes,
        deadline: addDays(today, 20),
        adaptive: false,
        milestoneOn: null,
        minutesPerDay: 5,
        newWords: { kind: 'ownPace' },
      },
      T0,
    );
    const deadline = getTodayPlan(db, 'ja', now);
    expect(flexible.newLeft).toBe(0);
    expect(deadline.reviewsLeft).toBe(flexible.reviewsLeft);
    expect(deadline.reviewsLeft).toBeLessThan(60);
  });
});

describe('saving and keeping the rule', () => {
  test('kept through an edit of the minutes or reminders; dropped when the day or the words change', () => {
    const scopes = folderOf(10);
    const rule: NewWordRule = { kind: 'by', lastNewDay: addDays(today, 5) };
    const base = { scopes, deadline: addDays(today, 10), minutesPerDay: 10 };
    saveGoal(db, 'ja', { ...base, newWords: rule }, T0);
    saveGoal(db, 'ja', { ...base, minutesPerDay: 15, reminderTimes: ['07:30'] }, T0);
    expect(getGoal(db, 'ja')!.newWords).toEqual(rule);
    saveGoal(db, 'ja', { ...base, deadline: addDays(today, 12) }, T0);
    expect(getGoal(db, 'ja')!.newWords).toBeNull();
  });

  test('a goal saved before (no rule) keeps its first-days spread', () => {
    const scopes = folderOf(50);
    saveGoal(db, 'ja', { scopes, deadline: addDays(today, 13) }, T0);
    // 14 days, the last fifth (2) for reviews: 50 words over 12 days, 5 today (goalPlan).
    expect(getGoalProgress(db, 'ja', T0)!.plan.dailyNew).toBe(5);
    expect(getGoal(db, 'ja')!.newWords).toBeNull();
  });

  test('a spread must end on a real day from today to the deadline; an adaptive goal has none', () => {
    const scopes = folderOf(5);
    const base = { scopes, deadline: addDays(today, 10), minutesPerDay: 10 };
    for (const lastNewDay of [addDays(today, -1), addDays(today, 11), '2026-13-40']) {
      expect(() =>
        saveGoal(db, 'ja', { ...base, newWords: { kind: 'by', lastNewDay } }, T0),
      ).toThrow();
    }
    expect(() =>
      saveGoal(
        db,
        'ja',
        { ...base, deadline: null, adaptive: true, newWords: { kind: 'ownPace' } },
        T0,
      ),
    ).toThrow();
  });
});

describe('journeys become a deadline goal or a flexible goal when next edited', () => {
  function journey(milestone: number) {
    const scopes = folderOf(12);
    const ids = listCardsWithProgress(db, 'ja', undefined).map((r) => r.card.id);
    const words = ids.slice(0, 8);
    saveGoal(
      db,
      'ja',
      {
        scopes,
        words,
        deadline: addDays(today, 40),
        milestoneOn: addDays(today, milestone),
        minutesPerDay: 10,
        coverageTarget: 0.95,
      },
      T0,
    );
    gradeCard(db, words[0], 'good', atDay(0, 10));
    gradeCard(db, words[1], 'again', atDay(0, 10, 1));
    return { scopes, words };
  }
  const progressOf = () =>
    listCardsWithProgress(db, 'ja', undefined).map(({ card, due, state }) => ({
      id: card.id,
      due,
      state,
    }));

  test('its chosen day still ahead: a deadline goal on that day, with the same words, target and progress', () => {
    const { scopes, words } = journey(20);
    const edited = getGoal(db, 'ja')!;
    expect(edited.adaptive).toBe(true);
    const deadline = deadlineOnEdit(edited, toDayKey(atDay(5)));
    expect(deadline).toBe(addDays(today, 20));
    const progress = progressOf();
    saveGoal(
      db,
      'ja',
      {
        scopes,
        deadline,
        adaptive: false,
        milestoneOn: null,
        minutesPerDay: 10,
        newWords: { kind: 'by', lastNewDay: addDays(today, 15) },
      },
      atDay(5),
    );
    const goal = getGoal(db, 'ja')!;
    expect(goal).toMatchObject({
      adaptive: false,
      deadline: addDays(today, 20),
      coverageTarget: 0.95,
    });
    expect([...goal.words!].sort()).toEqual([...words].sort());
    expect(progressOf()).toEqual(progress);
  });

  test('its chosen day passed: a flexible goal, with the same words and progress', () => {
    const { scopes, words } = journey(3);
    const deadline = deadlineOnEdit(getGoal(db, 'ja')!, toDayKey(atDay(5)));
    expect(deadline).toBeNull();
    const progress = progressOf();
    saveGoal(
      db,
      'ja',
      { scopes, deadline, adaptive: true, milestoneOn: null, minutesPerDay: 10 },
      atDay(5),
    );
    const goal = getGoal(db, 'ja')!;
    expect(goal).toMatchObject({ adaptive: true, milestoneOn: null, newWords: null });
    expect([...goal.words!].sort()).toEqual([...words].sort());
    expect(progressOf()).toEqual(progress);
  });

  test('other goals keep their own deadline, or none', () => {
    const scopes = folderOf(3);
    saveGoal(db, 'ja', { scopes, deadline: addDays(today, 9) }, T0);
    expect(deadlineOnEdit(getGoal(db, 'ja')!, today)).toBe(addDays(today, 9));
    saveGoal(
      db,
      'ja',
      { scopes, deadline: null, adaptive: true, milestoneOn: null, minutesPerDay: 5 },
      T0,
    );
    expect(deadlineOnEdit(getGoal(db, 'ja')!, today)).toBeNull();
  });
});

describe('goals saved before the rule existed keep working after the upgrade, until edited', () => {
  test('an existing deadline goal: same plan, same top-ups, no rule; a rule only once saved with one', async () => {
    // A phone just before migration 0020, with a deadline goal on 50 words and a weak studied word.
    const before = readJournal().findIndex((e) => e.tag.startsWith('0020_'));
    const raw = await createTestDb(before);
    const old = drizzleFor(raw);
    const folder = createFolder(old, '駅', atDay(-30));
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      ids.push(
        createCard(old, { term: `語${i}`, folderId: folder.id, language: 'ja' }, atDay(-30)).id,
      );
    }
    gradeCard(old, ids[0], 'good', atDay(-30));
    raw
      .prepare(
        'UPDATE review_states SET state = 2, stability = 3, last_review = ?, due = ? WHERE card_id = ?',
      )
      .run(atDay(-20).getTime(), atDay(30).getTime(), ids[0]);
    raw
      .prepare(
        `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
           reminder_times, final_check, adaptive, memory_milestone, celebrated_milestone,
           coverage_target, created_at, updated_at)
         VALUES ('g', 'ja', 'active', 'folders', ?, ?, NULL, '[]', 0, 0, 0, 0, 90, ?, ?)`,
      )
      .run(addDays(today, 13), today, T0.getTime(), T0.getTime());
    raw
      .prepare(
        `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
         VALUES ('t', 'g', 'folder', ?, ?, ?)`,
      )
      .run(folder.id, T0.getTime(), T0.getTime());
    const progress = () => raw.prepare('SELECT * FROM review_states ORDER BY card_id').all();
    const was = progress();

    await upgradeTestDb(raw, before);
    const upgraded = drizzleFor(raw);
    const goal = getGoal(upgraded, 'ja')!;
    expect(goal).toMatchObject({
      id: 'g',
      status: 'active',
      deadline: addDays(today, 13),
      newWords: null,
    });
    // Its own rule (the first-days spread): 50 words over 12 days, 5 today, as before.
    expect(getGoalProgress(upgraded, 'ja', T0)!.plan.dailyNew).toBe(5);
    expect(getTodayPlan(upgraded, 'ja', T0).newLeft).toBe(5);
    // Its last days still bring the weak word forward.
    expect(getTopUpCardIds(upgraded, 'ja', atDay(11))).toEqual([ids[0]]);
    expect(progress()).toEqual(was);

    // Edited without a new rule (minutes only): still its own rule.
    saveGoal(
      upgraded,
      'ja',
      { scopes: goal.scopes, deadline: goal.deadline, minutesPerDay: 15 },
      T0,
    );
    expect(getGoal(upgraded, 'ja')!.newWords).toBeNull();
    // Saved with the rule its check chose: that rule from then on.
    const rule: NewWordRule = { kind: 'by', lastNewDay: addDays(today, 9) };
    saveGoal(
      upgraded,
      'ja',
      { scopes: goal.scopes, deadline: goal.deadline, minutesPerDay: 15, newWords: rule },
      T0,
    );
    expect(getGoal(upgraded, 'ja')!.newWords).toEqual(rule);
    expect(progress()).toEqual(was);
  });
});
