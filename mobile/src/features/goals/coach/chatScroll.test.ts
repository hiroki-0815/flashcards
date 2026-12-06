// The coach's chat follows the newest message without hiding the first ones under the header.
import { shouldFollowNewest } from './chatScroll';

const VIEW = 800; // the scroll view, including the part under the header
const HEADER = 100;

test('a short conversation stays where it is: its first message is never pushed under the header', () => {
  expect(shouldFollowNewest(300, VIEW, HEADER)).toBe(false);
  expect(shouldFollowNewest(VIEW - HEADER, VIEW, HEADER)).toBe(false); // exactly fits
});

test('once it is taller than what can be seen, it follows the newest message', () => {
  expect(shouldFollowNewest(VIEW - HEADER + 1, VIEW, HEADER)).toBe(true);
  expect(shouldFollowNewest(5000, VIEW, HEADER)).toBe(true);
});

test('before the screen has been measured, it does not scroll', () => {
  expect(shouldFollowNewest(5000, 0, HEADER)).toBe(false);
});
