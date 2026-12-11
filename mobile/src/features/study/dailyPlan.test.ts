// Unified study U1: today's list. Requirements (approved 2026-12-06): due reviews from the whole
// library; new words = the goal's daily share from its places, or 10 without a goal; new words
// spread through the reviews with the first one early, so reviews can't crowd them out; words
// studied today are done; a goal's minutes cap the reviews (never the planned new words);
// extra practice never brings new words.
import {
  extraPractice,
  interleave,
  NEW_WORDS_PER_DAY,
  planDay,
  type DailyPlanInput,
} from './dailyPlan';
import type { QueueItem } from './queue';

const NOW = new Date(2026, 11, 6, 8, 0); // Sun 6 Dec, 08:00 local
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour, 0);

const review = (id: string, due: Date): QueueItem => ({ id, due, state: 2, createdAt: at(1) });
const fresh = (id: string, added: Date): QueueItem => ({
  id,
  due: added,
  state: 0,
  createdAt: added,
});

const plan = (items: QueueItem[], over: Partial<DailyPlanInput> = {}) =>
  planDay({
    items,
    now: NOW,
    studiedToday: new Set(),
    newPool: null,
    newPerDay: NEW_WORDS_PER_DAY,
    newStartedToday: 0,
    ...over,
  });

const reviews = (n: number, prefix = 'r') =>
  Array.from({ length: n }, (_, i) =>
    review(`${prefix}${String(i).padStart(2, '0')}`, new Date(at(5).getTime() + i * 60_000)),
  );
const news = (n: number, prefix = 'n') =>
  Array.from({ length: n }, (_, i) =>
    fresh(`${prefix}${String(i).padStart(2, '0')}`, new Date(at(1).getTime() + i * 60_000)),
  );

test('without a goal: 10 new words a day', () => {
  expect(NEW_WORDS_PER_DAY).toBe(10);
  expect(plan(news(25)).newLeft).toBe(10);
});

test('due today means before midnight tonight; not-due reviews wait', () => {
  const result = plan([
    review('overdue', at(2)),
    review('tonight', new Date(2026, 11, 6, 23, 59)),
    review('midnight', new Date(2026, 11, 7, 0, 0)),
    review('later', at(10)),
  ]);
  expect(result.queue).toEqual(['overdue', 'tonight']);
});

test('reviews come most overdue first; new words oldest added first', () => {
  const result = plan(
    [review('b', at(4)), review('a', at(3)), fresh('n2', at(2)), fresh('n1', at(1))],
    { newPerDay: 2 },
  );
  expect(result.queue).toEqual(['a', 'b', 'n1', 'n2']);
});

test('new words are spread through the reviews, the first one early', () => {
  expect(
    interleave(
      reviews(30).map((r) => r.id),
      ['x', 'y', 'z'],
    )
      .map((id, i) => (id.length === 1 ? i + 1 : 0))
      .filter(Boolean),
  ).toEqual([3, 13, 23]);
  // Fewer reviews than the lead: new words right after them.
  expect(interleave(['r1'], ['x', 'y'])).toEqual(['r1', 'x', 'y']);
  expect(interleave([], ['x', 'y'])).toEqual(['x', 'y']);
  expect(interleave(['r1', 'r2'], [])).toEqual(['r1', 'r2']);
});

test('reviews never crowd out new words: a 5-card session with many reviews still has one', () => {
  const result = plan([...reviews(40), ...news(5)], { newPerDay: 1 });
  expect(result.queue.slice(0, 5)).toContain('n00');
  expect(result.queue).toHaveLength(41);
});

test('every card once; nothing lost from the list', () => {
  const items = [...reviews(17), ...news(4)];
  const { queue } = plan(items, { newPerDay: 4 });
  expect([...queue].sort()).toEqual(items.map((i) => i.id).sort());
});

test('with a goal: new words only from its places, as many as its daily share', () => {
  const pool = new Set(['g1', 'g2', 'g3']);
  const items = [
    fresh('other', at(1, 1)),
    fresh('g1', at(1, 2)),
    fresh('g2', at(1, 3)),
    fresh('g3', at(1, 4)),
  ];
  const result = plan(items, { newPool: pool, newPerDay: 2 });
  expect(result.queue).toEqual(['g1', 'g2']);
  expect(result.newLeft).toBe(2);
});

test('a goal asking for no new words today: none, even though the usual allowance is 10', () => {
  expect(plan(news(5), { newPool: new Set(news(5).map((n) => n.id)), newPerDay: 0 }).newLeft).toBe(
    0,
  );
});

test('new words started today count against the day; never below zero', () => {
  expect(plan(news(10), { newPerDay: 3, newStartedToday: 2 }).newLeft).toBe(1);
  expect(plan(news(10), { newPerDay: 3, newStartedToday: 5 }).newLeft).toBe(0);
});

test('words studied today are done: not left, even if due again (an "Again" answer)', () => {
  const items = [review('again', at(6, 8)), review('todo', at(5)), fresh('started', at(1))];
  const result = plan(items, { studiedToday: new Set(['again', 'started']), newStartedToday: 1 });
  expect(result.queue).toEqual(['todo']);
});

test('a deadline top-up is reviewed today although not due yet', () => {
  const result = plan([review('top', at(20)), review('due', at(5))], { early: new Set(['top']) });
  expect(result.queue).toEqual(['due', 'top']);
});

test("a goal's minutes cap the reviews (most overdue kept), never the planned new words", () => {
  const result = plan([...reviews(30), ...news(3)], { newPerDay: 3, reviewBudget: 5 });
  expect(result.reviewsLeft).toBe(5);
  expect(result.newLeft).toBe(3);
  expect(result.queue.filter((id) => id.startsWith('r'))).toEqual([
    'r00',
    'r01',
    'r02',
    'r03',
    'r04',
  ]);
  expect(plan(reviews(3), { reviewBudget: -4 }).reviewsLeft).toBe(0);
  expect(plan(reviews(3), { reviewBudget: null }).reviewsLeft).toBe(3);
});

test('nothing to do: an empty list', () => {
  expect(plan([])).toEqual({
    queue: [],
    reviewsLeft: 0,
    reviewsDue: 0,
    goalReviewsLeft: 0,
    newLeft: 0,
  });
});

test('extra practice: studied words not studied today, due soonest first; never new words', () => {
  const items = [
    review('late', at(20)),
    review('soon', at(8)),
    review('today', at(6, 9)),
    fresh('new', at(1)),
  ];
  expect(extraPractice(items, new Set(['today']))).toEqual(['soon', 'late']);
  expect(extraPractice([fresh('new', at(1))], new Set())).toEqual([]);
});

describe("the goal's reviews told apart (P5: shown apart from the rest of the library)", () => {
  test("reviews of the goal's words are counted apart from the rest", () => {
    const goal = reviews(3, 'g');
    const other = reviews(5, 'o');
    const p = plan([...goal, ...other], { newPool: new Set(goal.map((r) => r.id)) });
    expect(p.reviewsLeft).toBe(8);
    expect(p.goalReviewsLeft).toBe(3);
  });
  test('only what is still left today: a goal word answered today and one not due are not counted', () => {
    const goal = [...reviews(3, 'g'), review('later', at(9))];
    const p = plan(goal, {
      newPool: new Set(goal.map((r) => r.id)),
      studiedToday: new Set(['g00']),
    });
    expect(p.goalReviewsLeft).toBe(2);
  });
  test("within the daily time's review cap: only the reviews that fit are counted", () => {
    // Most overdue first: the two oldest reviews are the rest of the library's.
    const other = [review('o1', at(1)), review('o2', at(2))];
    const goal = reviews(3, 'g');
    const p = plan([...other, ...goal], {
      newPool: new Set(goal.map((r) => r.id)),
      reviewBudget: 3,
    });
    expect(p.reviewsLeft).toBe(3);
    expect(p.goalReviewsLeft).toBe(1);
    // Every review due today stays known apart from today's list: 5, of which 3 fit.
    expect(p.reviewsDue).toBe(5);
  });
  test('without a goal there are no goal reviews', () => {
    expect(plan(reviews(4)).goalReviewsLeft).toBe(0);
  });
});

test('without a cap every due review is on the list (due equals left)', () => {
  const p = plan([...reviews(4), review('done', at(5))], { studiedToday: new Set(['done']) });
  expect(p.reviewsLeft).toBe(4);
  expect(p.reviewsDue).toBe(4);
});
