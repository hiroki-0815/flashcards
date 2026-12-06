// Task 4.4: what a session studies today. Times are in the phone's local time zone.
import { NEW_WORDS_PER_DAY as NEW_CARDS_PER_DAY } from './dailyPlan';
import { buildQueue, orderAllCards, startOfLocalDay, type QueueItem } from './queue';

// 9:00 local on 4 Dec 2026.
const NOW = new Date(2026, 11, 4, 9, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

const studied = (id: string, due: Date, state = 2): QueueItem => ({
  id,
  due,
  state,
  createdAt: at(1, 8),
});
const fresh = (id: string, createdAt: Date): QueueItem => ({
  id,
  due: createdAt,
  state: 0,
  createdAt,
});

test('a studied card due earlier today or overdue is included', () => {
  expect(buildQueue([studied('a', at(4, 7)), studied('b', at(1, 9))], NOW, 0)).toEqual(['b', 'a']);
});

test('a card due later today (e.g. this evening) is included: today means the whole day', () => {
  expect(buildQueue([studied('evening', at(4, 23, 59))], NOW, 0)).toEqual(['evening']);
});

test('a card due tomorrow is not included, even just after midnight', () => {
  expect(buildQueue([studied('tomorrow', at(5, 0, 0))], NOW, 0)).toEqual([]);
});

test('cards being learned or relearned (due soon) are included', () => {
  const items = [studied('learning', at(4, 9, 10), 1), studied('relearning', at(4, 9, 5), 3)];
  expect(buildQueue(items, NOW, 0)).toEqual(['relearning', 'learning']);
});

test('reviews come first, most overdue first; then new cards, oldest added first', () => {
  const items = [
    fresh('new-late', at(3, 12)),
    studied('due-today', at(4, 8)),
    fresh('new-early', at(2, 12)),
    studied('overdue', at(2, 8)),
  ];
  expect(buildQueue(items, NOW, 10)).toEqual(['overdue', 'due-today', 'new-early', 'new-late']);
});

test('new cards are limited to what is left of today’s allowance', () => {
  const items = Array.from({ length: 30 }, (_, i) =>
    fresh(`n${String(i).padStart(2, '0')}`, at(3, 0, i)),
  );
  expect(buildQueue(items, NOW, NEW_CARDS_PER_DAY)).toHaveLength(NEW_CARDS_PER_DAY);
  expect(buildQueue(items, NOW, 5)).toEqual(['n00', 'n01', 'n02', 'n03', 'n04']);
  expect(buildQueue(items, NOW, 0)).toEqual([]);
  expect(buildQueue(items, NOW, -3)).toEqual([]); // over the limit already
});

test('the new-card limit never hides due reviews', () => {
  const items = [studied('r1', at(4, 6)), studied('r2', at(4, 7)), fresh('n', at(3, 0))];
  expect(buildQueue(items, NOW, 0)).toEqual(['r1', 'r2']);
});

test('nothing to study gives an empty queue', () => {
  expect(buildQueue([], NOW, 20)).toEqual([]);
});

test('equal times keep a stable order (by id), so the queue never shuffles', () => {
  const t = at(4, 8);
  expect(buildQueue([studied('b', t), studied('a', t)], NOW, 0)).toEqual(['a', 'b']);
});

test('the day starts at local midnight', () => {
  expect(startOfLocalDay(at(4, 23, 59))).toEqual(at(4, 0, 0));
  expect(startOfLocalDay(at(5, 0, 0))).toEqual(at(5, 0, 0));
});

describe('orderAllCards: every card, today’s first', () => {
  test('nothing is ever left out, whatever its due date or the new-card limit', () => {
    const items = [
      studied('later', at(20, 8)),
      fresh('n1', at(2, 0)),
      fresh('n2', at(3, 0)),
      studied('today', at(4, 7)),
    ];
    expect(orderAllCards(items, NOW, 1).sort()).toEqual(['later', 'n1', 'n2', 'today']);
  });

  test('order: due today, new within the limit, not yet due (soonest first), then extra new cards', () => {
    const items = [
      fresh('extra-new', at(3, 0)),
      studied('next-month', at(30, 8)),
      studied('tomorrow', at(5, 8)),
      fresh('new', at(2, 0)),
      studied('due', at(4, 6)),
    ];
    expect(orderAllCards(items, NOW, 1)).toEqual([
      'due',
      'new',
      'tomorrow',
      'next-month',
      'extra-new',
    ]);
  });

  test('with nothing due today, the soonest cards come first', () => {
    const items = [studied('b', at(9, 8)), studied('a', at(6, 8))];
    expect(orderAllCards(items, NOW, 0)).toEqual(['a', 'b']);
  });
});
