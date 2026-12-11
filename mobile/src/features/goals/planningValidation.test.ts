// P7 validation (2026-12-11): the all-word planner end to end, with the real engine, across goal
// sizes, records and daily times. Requirements (docs/development-plan.md, P1–P7):
// - New goals aim at every word; adjusting the daily time never drops words.
// - The recommendation is the efficient time; more time is never recommended because it was
//   asked for, and less time never makes a milestone earlier.
// - The faster-progress pace is offered only when it is meaningfully faster.
// - A deadline is judged; every alternative offered works when checked on its own.
// - Other words' reviews compete for the daily time: they never make dates earlier.
// - A short record is provisional; a long, steady one is the learner's own (personal).
// - The same request at the same moment gives the same plan.
import type { DatabaseSync } from 'node:sqlite';

import { newId } from '@/db/ids';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { insertCard } from '@/features/cards/cardRepository';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { insertNewReviewState } from '@/features/study/reviewStateRepository';
import { gradeCard } from '@/features/study/reviewService';
import { normalizeTerm } from '@/lib/text';

import { meaningfullyFaster } from './allWordPlan';
import { ALL_WORD_MINUTES } from './allWordsPlan';
import { addDays, daysBetween, toDayKey, type DayKey } from './goalPlan';
import type { DayRange } from './memorization';
import type { Milestones, Pace } from './memorizationPlan';
import { memorizationPlanResult } from './memorizationService';

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(2026, 11, 11, 9, 0); // Fri 11 Dec 2026, 09:00 local
const TODAY = toDayKey(T0);
const at = (days: number, minute = 0) => new Date(2026, 11, 11 + days, 9, minute);
const SLOW = 180_000;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

/** `n` new words in a folder of their own (inserted in one go: 500 words stay fast). */
function addFolder(name: string, n: number, when = at(-60)): { id: string; cards: string[] } {
  const folderId = createFolder(db, name, when).id;
  const first = createCard(db, { term: `${name}0`, folderId }, when);
  const cards = [first.id];
  db.transaction((tx) => {
    for (let i = 1; i < n; i++) {
      const id = newId();
      const term = `${name}${i}`;
      insertCard(tx, {
        ...first,
        id,
        position: first.position - i,
        term,
        termNormalized: normalizeTerm(term),
      });
      insertNewReviewState(tx, id, when);
      cards.push(id);
    }
  });
  return { id: folderId, cards };
}

/**
 * A steady learner's record: 120 other words, 8 started a day over 15 days, each reviewed
 * (Good) when it came due, through yesterday. Over 100 reviews on over 14 days: personal.
 */
function steadyRecord() {
  const { cards } = addFolder('既習', 120, at(-60));
  cards.forEach((id, k) => {
    const start = -45 + Math.floor(k / 8);
    gradeCard(db, id, 'good', at(start, k % 8));
    gradeCard(db, id, 'good', at(start + 3, k % 8));
    gradeCard(db, id, 'good', at(start + 12, k % 8));
    if (start + 30 < 0) gradeCard(db, id, 'good', at(start + 30, k % 8));
  });
}

/** `n` other words started long ago and forgotten: all due today (overdue). */
function overdueRecord(n: number) {
  const { cards } = addFolder('復習', n, at(-60));
  cards.forEach((id, k) => {
    gradeCard(db, id, 'good', at(-40, k % 50));
    gradeCard(db, id, 'again', at(-5, k % 50));
  });
}

const request = (
  folderId: string,
  minutesPerDay: number | null,
  deadline: DayKey | null = null,
) => ({
  scopes: [{ kind: 'folder' as const, folderId }],
  words: null,
  minutesPerDay,
  deadline,
});

const plan = (folderId: string, minutes: number | null = null, deadline: DayKey | null = null) =>
  memorizationPlanResult(db, 'ja', request(folderId, minutes, deadline), 1, { now: T0 });

/** A milestone's likely day, or the far future when not within the year (never earlier). */
const likely = (range: DayRange | null) => range?.likely ?? '9999-12-31';
const MILESTONES = ['firstLearning', 'held90', 'held95', 'all'] as const;
const lateOf = (range: DayRange | null) => range?.late ?? '9999-12-31';
/** With more time (`more`), no milestone's likely or late day is later than with less. */
function notLaterWithMoreTime(less: Milestones, more: Milestones) {
  for (const m of MILESTONES) {
    expect([m, likely(more[m]) <= likely(less[m])]).toEqual([m, true]);
    expect([m, lateOf(more[m]) <= lateOf(less[m])]).toEqual([m, true]);
  }
}
/** What is shown is never earlier than the time's own simulation (no optimistic bias). */
function neverEarlierThanSimulated(pace: Pace) {
  const own = pace.simulated!;
  for (const m of MILESTONES) {
    expect([m, likely(pace.milestones[m]) >= likely(own[m])]).toEqual([m, true]);
    expect([m, lateOf(pace.milestones[m]) >= lateOf(own[m])]).toEqual([m, true]);
  }
}
/**
 * Raw contradictions outside the forecast's own uncertainty: a longer time's likely day after
 * a shorter time's late day (80% of runs). Reconciling hides only differences within the range.
 */
function largeContradictions(paces: Pace[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < paces.length; i++) {
    for (let j = i + 1; j < paces.length; j++) {
      for (const m of MILESTONES) {
        const less = paces[i].simulated![m];
        const more = paces[j].simulated![m];
        if (less?.late && more && more.likely > less.late) {
          found.push(
            `${m}: ${paces[j].minutes} min ${more.likely} > ${paces[i].minutes} min late ${less.late}`,
          );
        }
      }
    }
  }
  return found;
}
/** Days reconciling moved each milestone's likely day later (0: unchanged). */
const shifts: Record<string, number[]> = {};
function recordShift(label: string, pace: Pace) {
  for (const m of ['held90', 'held95', 'all'] as const) {
    const own = pace.simulated![m];
    const shown = pace.milestones[m];
    if (own && shown) (shifts[m] ??= []).push(daysBetween(own.likely, shown.likely));
  }
}
afterAll(() => {
  for (const [m, list] of Object.entries(shifts)) {
    const moved = list.filter((d) => d > 0);
    console.log(
      `${m}: ${moved.length} of ${list.length} later, mean ${(list.reduce((a, b) => a + b, 0) / list.length).toFixed(1)} days, max ${Math.max(...list)}`,
    );
  }
});

describe.each([
  [20, 'new'],
  [100, 'new'],
  [500, 'new'],
  [100, 'steady'],
] as const)('%i words, a %s record', (words, record) => {
  test(
    'every word, the efficient time, other times keep the words and never come sooner with less',
    async () => {
      if (record === 'steady') steadyRecord();
      const { id } = addFolder('駅', words);
      const started = performance.now();
      const { plan: rec, confidence } = await plan(id);
      const recommendMs = performance.now() - started;
      console.info(`${words} words, ${record}: recommendation in ${Math.round(recommendMs)} ms`);

      // The record's confidence: none yet is provisional; a long steady one is personal.
      expect(confidence).toBe(record === 'steady' ? 'personal' : 'provisional');
      // Every word by default.
      expect(rec.target).toBe(1);
      expect(rec.totalWords).toBe(words);
      const details = rec.allWords!;
      expect(details.basis).toBe('own');
      expect(rec.recommendation).toBe('efficient');
      expect(ALL_WORD_MINUTES).toContain(rec.recommendedMinutes);
      expect(details.efficient!.minutes).toBe(rec.recommendedMinutes);
      expect(details.chosen.minutes).toBe(rec.recommendedMinutes);
      expect(details.chosen.milestones.all).not.toBeNull();

      // The faster pace: only when meaningfully faster, at a longer time.
      if (details.faster) {
        expect(details.faster.minutes).toBeGreaterThan(details.efficient!.minutes);
        // Claimed only from the efficient time's own dates, not reconciled ones.
        expect(
          meaningfullyFaster(TODAY, details.efficient!.simulated!, details.faster.milestones),
        ).toBe(true);
        neverEarlierThanSimulated(details.faster);
        notLaterWithMoreTime(details.efficient!.milestones, details.faster.milestones);
        expect(rec.moreTimeHelps).toBe(true);
      } else {
        expect(rec.moreTimeHelps).toBe(false);
      }

      // Every daily time the coach can list: the same words, the recommendation unchanged, and
      // less time never brings a milestone sooner.
      const times = [...ALL_WORD_MINUTES];
      const at: Milestones[] = [];
      const paces: Pace[] = [];
      for (const minutes of times) {
        const { plan: mine } = await plan(id, minutes);
        expect(mine.totalWords).toBe(words);
        expect(mine.target).toBe(1);
        expect(mine.minutes).toBe(minutes);
        expect(mine.allWords!.chosen.minutes).toBe(minutes);
        expect(mine.recommendedMinutes).toBe(rec.recommendedMinutes);
        expect(mine.recommendation).toBe('efficient');
        at.push(mine.allWords!.chosen.milestones);
        paces.push(mine.allWords!.chosen);
        neverEarlierThanSimulated(mine.allWords!.chosen);
        recordShift(`${words} ${record} ${minutes}`, mine.allWords!.chosen);
      }
      for (let k = 1; k < times.length; k++) notLaterWithMoreTime(at[k - 1], at[k]);
      // The recommended time shows what that time shows anywhere else (coach list, form, goal).
      expect(details.chosen).toEqual(paces[times.indexOf(rec.recommendedMinutes as never)]);
      expect(largeContradictions(paces)).toEqual([]);
      for (let k = 0; k < times.length; k++) {
        if (times[k] < rec.recommendedMinutes) {
          notLaterWithMoreTime(at[k], details.chosen.milestones);
        } else if (times[k] > rec.recommendedMinutes) {
          notLaterWithMoreTime(details.chosen.milestones, at[k]);
        }
      }

      // The same request at the same moment: the same plan.
      expect((await plan(id)).plan).toEqual(rec);
      // Responsiveness (loose: the iPhone's own timings are measured on the device).
      expect(recommendMs).toBeLessThan(60_000);
    },
    SLOW,
  );
});

describe('other words compete for the daily time', () => {
  test(
    'reviews due from other words never bring a date sooner, and are counted for today',
    async () => {
      const { id } = addFolder('駅', 100);
      const { plan: alone } = await plan(id, 15);
      overdueRecord(150);
      const { plan: busy } = await plan(id, 15);
      expect(busy.totalWords).toBe(100);
      expect(alone.reviews.otherAnswersToday).toBe(0);
      expect(busy.reviews.otherAnswersToday).toBeGreaterThanOrEqual(150);
      expect(busy.reviews.otherShareToday).toBeGreaterThan(0);
      notLaterWithMoreTime(busy.allWords!.chosen.milestones, alone.allWords!.chosen.milestones);
      expect(busy.recommendedMinutes).toBeGreaterThanOrEqual(alone.recommendedMinutes);
    },
    SLOW,
  );
});

describe('a fixed deadline', () => {
  test(
    'too soon: not likely, and every alternative offered is likely when checked on its own',
    async () => {
      const { id } = addFolder('駅', 100);
      const deadline = addDays(TODAY, 14);
      const { plan: mine } = await plan(id, 10, deadline);
      const check = mine.deadline!;
      expect(check.estimable).toBe(true);
      if (!check.estimable) return;
      expect(check.likelihood).not.toBe('likely');
      expect(check.alternatives.length).toBeGreaterThan(0);
      expect(mine.totalWords).toBe(100); // the words stay; the time or the day moves
      for (const alt of check.alternatives) {
        expect(alt.kind).not.toBe('fewerWords');
        const { plan: other } =
          alt.kind === 'moreMinutes'
            ? await plan(id, alt.minutesPerDay, deadline)
            : await plan(id, 10, alt.kind === 'laterDay' ? alt.day : deadline);
        const verdict = other.deadline!;
        expect([alt.kind, verdict.estimable && verdict.likelihood]).toEqual([alt.kind, 'likely']);
      }
    },
    SLOW,
  );

  test(
    "a roomy deadline is likely, offers nothing, and keeps the flexible plan's dates",
    async () => {
      const { id } = addFolder('駅', 100);
      const { plan: flexible } = await plan(id, 15);
      const late = flexible.allWords!.chosen.milestones.all!.late!;
      const { plan: mine } = await plan(id, 15, addDays(late, 30));
      const check = mine.deadline!;
      expect(check.estimable && check.likelihood).toBe('likely');
      expect(check.estimable && check.alternatives).toEqual([]);
      expect(mine.allWords!.chosen.milestones).toEqual(flexible.allWords!.chosen.milestones);
    },
    SLOW,
  );
});

test('planning reads only: no card, progress or answer changes', async () => {
  steadyRecord();
  const { id } = addFolder('駅', 20);
  const snapshot = () =>
    JSON.stringify([
      sqlite.prepare('SELECT * FROM review_states ORDER BY card_id').all(),
      sqlite.prepare('SELECT count(*) AS n FROM review_logs').get(),
      sqlite.prepare('SELECT count(*) AS n FROM study_plans').get(),
    ]);
  const before = snapshot();
  await plan(id);
  await plan(id, 30, addDays(TODAY, 20));
  expect(snapshot()).toBe(before);
});
