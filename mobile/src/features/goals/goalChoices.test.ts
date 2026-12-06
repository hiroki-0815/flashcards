// The daily time the Study Coach recommends: realistic for the plan, and one the learner can pick.
import { MINUTE_CHOICES, recommendedMinutes } from './goalChoices';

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

test('above the longest choice: the next 5 minutes', () => {
  expect(recommendedMinutes(60)).toBe(60);
  expect(recommendedMinutes(61)).toBe(65);
  expect(recommendedMinutes(75)).toBe(75);
});

test('every recommendation up to an hour is one of the choices', () => {
  for (let needed = 0; needed <= 60; needed++) {
    expect(MINUTE_CHOICES).toContain(recommendedMinutes(needed));
  }
});
