import {
  elapsedOf,
  formatClock,
  pauseTimer,
  resumeTimer,
  secondsLeft,
  startTimer,
} from './sessionTimer';

const S = 1000;

test('time counts while the app is open', () => {
  expect(elapsedOf(startTimer(0, 100 * S), 130 * S)).toBe(30 * S);
});

test('time in the background is not counted', () => {
  let timer = startTimer(0, 0);
  timer = pauseTimer(timer, 60 * S); // phone in the pocket after 1 minute
  expect(elapsedOf(timer, 20 * 60 * S)).toBe(60 * S);
  timer = resumeTimer(timer, 20 * 60 * S); // back 19 minutes later
  expect(elapsedOf(timer, 20 * 60 * S + 30 * S)).toBe(90 * S);
});

test('pausing or resuming twice changes nothing', () => {
  const paused = pauseTimer(startTimer(0, 0), 10 * S);
  expect(pauseTimer(paused, 50 * S)).toEqual(paused);
  const running = resumeTimer(paused, 60 * S);
  expect(resumeTimer(running, 90 * S)).toEqual(running);
});

test('a resumed session continues from the time it had already used', () => {
  expect(elapsedOf(startTimer(2 * 60 * S, 0), 30 * S)).toBe(150 * S);
});

test('a clock set backwards never makes time negative', () => {
  expect(elapsedOf(startTimer(5 * S, 100 * S), 50 * S)).toBe(5 * S);
});

test('seconds left round up, stop at zero, and no limit has none', () => {
  expect(secondsLeft(300, 0)).toBe(300);
  expect(secondsLeft(300, 299_001)).toBe(1); // shows 0:01 until it is really over
  expect(secondsLeft(300, 300_000)).toBe(0);
  expect(secondsLeft(300, 999_000)).toBe(0);
  expect(secondsLeft(null, 999_000)).toBeNull();
});

test.each([
  [300, '5:00'],
  [245, '4:05'],
  [59, '0:59'],
  [0, '0:00'],
  [600, '10:00'],
])('%p seconds reads %p', (seconds, text) => {
  expect(formatClock(seconds)).toBe(text);
});
