// The daily time the Study Coach recommends: realistic for the plan, and one the learner can pick.
import { isSevere, MINUTE_CHOICES, recommendedMinutes } from './goalChoices';

test('the smallest choice that covers the busiest day', () => {
  expect(recommendedMinutes(12)).toBe(15);
  expect(recommendedMinutes(15)).toBe(15); // exactly enough is enough
  expect(recommendedMinutes(16)).toBe(20);
  expect(recommendedMinutes(37)).toBe(45);
});

test('a light plan still gets the first choice, never 0', () => {
  expect(recommendedMinutes(1)).toBe(5);
  expect(recommendedMinutes(0)).toBe(5);
});

test('never more than an hour (the longest choice): above it, no recommendation', () => {
  expect(recommendedMinutes(60)).toBe(60);
  expect(recommendedMinutes(61)).toBeNull();
  expect(recommendedMinutes(255)).toBeNull();
});

test('severely unrealistic: the busiest day needs more than 1.5 times the minutes', () => {
  expect(isSevere(90, 60)).toBe(false); // exactly 1.5×: still "a bit tight"
  expect(isSevere(91, 60)).toBe(true);
  expect(isSevere(68, 60)).toBe(false);
  expect(isSevere(287, 60)).toBe(true);
  expect(isSevere(8, 5)).toBe(true);
});

test('every recommendation up to an hour is one of the choices', () => {
  for (let needed = 0; needed <= 60; needed++) {
    expect(MINUTE_CHOICES).toContain(recommendedMinutes(needed));
  }
});
