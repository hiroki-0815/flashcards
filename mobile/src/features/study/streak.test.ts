// Task 4.7: streaks. Local times.
import { currentStreak, localDayKey } from './streak';

const at = (month: number, day: number, hour = 12, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute);
const NOW = at(12, 4, 9);

test('no answers ever: no streak', () => {
  expect(currentStreak([], NOW)).toBe(0);
});

test('answering today starts a streak of 1', () => {
  expect(currentStreak([at(12, 4, 8)], NOW)).toBe(1);
});

test('consecutive days count, however many answers each day', () => {
  const times = [at(12, 2), at(12, 2, 20), at(12, 3, 7), at(12, 4, 8), at(12, 4, 8, 5)];
  expect(currentStreak(times, NOW)).toBe(3);
});

test('studied yesterday but not yet today: the streak is still alive', () => {
  expect(currentStreak([at(12, 2), at(12, 3)], NOW)).toBe(2);
});

test('a whole day missed breaks the streak', () => {
  expect(currentStreak([at(12, 1), at(12, 2)], NOW)).toBe(0);
  expect(currentStreak([at(11, 30), at(12, 1), at(12, 3), at(12, 4)], NOW)).toBe(2);
});

test('days follow local midnight: 23:59 and 00:00 are different days', () => {
  expect(currentStreak([at(12, 3, 23, 59), at(12, 4, 0, 0)], at(12, 4, 0, 1))).toBe(2);
});

test('a streak runs across month and year ends', () => {
  const times = [new Date(2026, 11, 30), new Date(2026, 11, 31), new Date(2027, 0, 1)];
  expect(currentStreak(times, new Date(2027, 0, 1, 18))).toBe(3);
  expect(currentStreak([at(11, 30), at(12, 1)], at(12, 1, 9))).toBe(2);
});

test('a long streak is counted in full', () => {
  const times = Array.from({ length: 400 }, (_, i) => new Date(2026, 11, 4 - i, 8));
  expect(currentStreak(times, NOW)).toBe(400);
});

test('answers in the future (clock changed) do not extend the streak', () => {
  expect(currentStreak([at(12, 5), at(12, 4)], NOW)).toBe(1);
});

test('day keys sort like dates', () => {
  expect(localDayKey(at(12, 4))).toBe(20261204);
  expect(localDayKey(at(1, 31))).toBeLessThan(localDayKey(at(2, 1)));
});
