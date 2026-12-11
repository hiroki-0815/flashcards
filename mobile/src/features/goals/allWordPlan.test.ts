// When the faster-progress plan is offered (P4b, approved 2026-12-10): only when a longer daily
// time reliably brings 90% or 95% meaningfully sooner: its late day (most outcomes) beats the
// efficient plan's likely day by at least two weeks and NEAR_SHARE (15%) of the time it takes.
import { fasterCandidate, meaningfullyFaster } from './allWordPlan';
import { addDays, type DayKey } from './goalPlan';
import type { Milestones } from './memorizationPlan';

const TODAY: DayKey = '2026-12-10';
const at = (likely: number, late: number) => ({
  likely: addDays(TODAY, likely),
  late: addDays(TODAY, late),
});
const m = (h90: [number, number] | null, h95: [number, number] | null): Milestones => ({
  firstLearning: null,
  held90: h90 && at(...h90),
  held95: h95 && at(...h95),
  all: at(250, 300),
});

describe('a meaningfully faster plan', () => {
  test('90% about five weeks sooner, reliably: offered', () => {
    expect(meaningfullyFaster(TODAY, m([88, 95], [142, 150]), m([50, 54], [140, 146]))).toBe(true);
  });
  test('sooner on average but its late day not two weeks ahead: not offered', () => {
    // Likely 75 vs 88, but late 80: only 8 days ahead of 88.
    expect(meaningfullyFaster(TODAY, m([88, 95], [142, 150]), m([75, 80], [140, 146]))).toBe(false);
  });
  test('two weeks is not enough when 15% of the time is more', () => {
    // 95% likely at day 200: 15% is 30 days; 20 days sooner (late) is not enough.
    expect(meaningfullyFaster(TODAY, m(null, [200, 210]), m(null, [175, 180]))).toBe(false);
    expect(meaningfullyFaster(TODAY, m(null, [200, 210]), m(null, [165, 170]))).toBe(true);
  });
  test('a faster plan with no late day (maybe not within the year) is not reliable', () => {
    const open: Milestones = {
      ...m(null, null),
      held90: { likely: addDays(TODAY, 20), late: null },
    };
    expect(meaningfullyFaster(TODAY, m([88, 95], null), open)).toBe(false);
  });
  test('exactly the needed gain counts', () => {
    // Likely at 88: 15% is 14 days (ceil 13.2), two weeks: 14 days.
    expect(meaningfullyFaster(TODAY, m([88, 95], null), m([70, 74], null))).toBe(true);
    expect(meaningfullyFaster(TODAY, m([88, 95], null), m([70, 75], null))).toBe(false);
  });
  test('a milestone only the faster plan reaches (with a late day) counts; none at all does not', () => {
    expect(meaningfullyFaster(TODAY, m(null, null), m([300, 340], null))).toBe(true);
    expect(meaningfullyFaster(TODAY, m(null, null), m(null, null))).toBe(false);
  });
});

describe('the faster candidate', () => {
  test('about twice the efficient time, at most the hour', () => {
    expect(fasterCandidate(5)).toBe(10);
    expect(fasterCandidate(10)).toBe(20);
    expect(fasterCandidate(15)).toBe(30);
    expect(fasterCandidate(20)).toBe(45);
    expect(fasterCandidate(30)).toBe(60);
    expect(fasterCandidate(45)).toBeNull();
    expect(fasterCandidate(60)).toBeNull();
  });
});
