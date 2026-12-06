// Which words a smaller goal covers (C8). Requirements: started words are never dropped (even
// when there are more of them than the goal's size); new words come in the order they are
// introduced (oldest added first); the result is stable and never empty by accident.
import { pickGoalWords, type WordRow } from './goalWords';

const at = (minute: number) => new Date(2026, 11, 4, 9, minute);
const word = (id: string, minute: number, state = 0): WordRow => ({
  id,
  state,
  createdAt: at(minute),
});

test('the first new words added come first, up to the number that fits', () => {
  const rows = [word('c', 3), word('a', 1), word('b', 2), word('d', 4)];
  expect(pickGoalWords(rows, 2)).toEqual(['a', 'b']);
});

test('started words always stay in, and do not use up the new words', () => {
  const rows = [word('new1', 1), word('learning', 5, 1), word('new2', 2), word('known', 6, 2)];
  expect(pickGoalWords(rows, 1)).toEqual(['learning', 'known', 'new1']);
});

test('more started words than the goal would hold: all of them stay, and no new words', () => {
  const rows = [word('s1', 1, 2), word('s2', 2, 1), word('s3', 3, 2), word('n1', 4)];
  expect(pickGoalWords(rows, 0)).toEqual(['s1', 's2', 's3']);
});

test('asking for more new words than there are takes them all', () => {
  expect(pickGoalWords([word('a', 1), word('b', 2)], 50)).toEqual(['a', 'b']);
});

test('nothing to take: no new words wanted and none started', () => {
  expect(pickGoalWords([word('a', 1)], 0)).toEqual([]);
  expect(pickGoalWords([], 10)).toEqual([]);
});

test('odd numbers are made safe: below zero is none, fractions round down', () => {
  expect(pickGoalWords([word('a', 1), word('b', 2)], -3)).toEqual([]);
  expect(pickGoalWords([word('a', 1), word('b', 2)], 1.9)).toEqual(['a']);
});

test('the same time added: decided by id, so the choice never changes between preview and save', () => {
  const rows = [word('z', 1), word('m', 1), word('a', 1)];
  expect(pickGoalWords(rows, 2)).toEqual(['a', 'm']);
  expect(pickGoalWords([...rows].reverse(), 2)).toEqual(['a', 'm']);
});

test('a word listed twice (overlapping folders) is taken once', () => {
  const rows = [word('a', 1), word('a', 1), word('b', 2)];
  expect(pickGoalWords(rows, 5)).toEqual(['a', 'b']);
});
