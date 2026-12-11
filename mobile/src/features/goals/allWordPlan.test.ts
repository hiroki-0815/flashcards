// When the faster-progress plan is offered (P4b, approved 2026-12-10): only when a longer daily
// time reliably brings 90% or 95% meaningfully sooner: its late day (most outcomes) beats the
// efficient plan's likely day by at least two weeks and NEAR_SHARE (15%) of the time it takes.
import {
  checkedLaterDay,
  fasterCandidate,
  meaningfullyFaster,
  reconcileMilestones,
} from './allWordPlan';
import { addDays, daysBetween, type DayKey } from './goalPlan';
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

// Reconciling daily times (P7, approved 2026-12-11): more time never shows a later date, and no
// date is earlier than the time's own simulation (no optimistic bias); where a longer time came
// out later, both show the later one (similar outcomes, not a precise difference).
describe('reconciling a daily time with longer ones', () => {
  const ms = (
    all: [number, number | null] | null,
    held95: [number, number | null] | null = [60, 90],
  ): Milestones => {
    const r = (v: [number, number | null] | null) =>
      v && { likely: addDays(TODAY, v[0]), late: v[1] === null ? null : addDays(TODAY, v[1]) };
    return { firstLearning: r([3, 3]), held90: r([30, 40]), held95: r(held95), all: r(all) };
  };

  test('longer times that are sooner, as expected: nothing changes', () => {
    const own = ms([200, 250]);
    expect(reconcileMilestones(own, [ms([180, 220]), ms([170, 200])])).toEqual(own);
  });

  test('a longer time that came out later: this time shows the later likely and late days', () => {
    const own = ms([200, 250], [50, 120]);
    const longer = ms([215, 240], [100, 110]);
    const got = reconcileMilestones(own, [longer]);
    expect(got.all).toEqual({ likely: addDays(TODAY, 215), late: addDays(TODAY, 250) });
    expect(got.held95).toEqual({ likely: addDays(TODAY, 100), late: addDays(TODAY, 120) });
    expect(got.held90).toEqual(own.held90);
  });

  test('never earlier than its own simulation, whatever the longer times say', () => {
    const own = ms([200, 250]);
    for (const other of [ms([1, 2]), ms([200, 250]), ms([300, 400])]) {
      const got = reconcileMilestones(own, [other]).all!;
      expect(got.likely >= own.all!.likely && got.late! >= own.all!.late!).toBe(true);
    }
  });

  test('the latest of several longer times counts', () => {
    const got = reconcileMilestones(ms([200, 250]), [ms([210, 230]), ms([205, 260])]);
    expect(got.all).toEqual({ likely: addDays(TODAY, 210), late: addDays(TODAY, 260) });
  });

  test('a longer time with no date within the year: none for this time either', () => {
    expect(reconcileMilestones(ms([200, 250]), [ms(null)]).all).toBeNull();
    expect(reconcileMilestones(ms(null), [ms([200, 250])]).all).toBeNull();
  });

  test('a late day not within the year stays unknown', () => {
    expect(reconcileMilestones(ms([200, 250]), [ms([210, null])]).all).toEqual({
      likely: addDays(TODAY, 210),
      late: null,
    });
  });

  test('no longer times (the hour): its own dates', () => {
    const own = ms([200, 250]);
    expect(reconcileMilestones(own, [])).toEqual(own);
  });
});

// A later deadline is offered only once the engine finds it likely (P7, approved 2026-12-11):
// checked a week at a time, never given an assumed chance.
describe('the later day offered for a deadline', () => {
  const verdicts =
    (byDay: Record<number, ['likely' | 'unlikely' | 'uncertain', number]>) =>
    async (day: DayKey) => {
      const [verdict, chance] = byDay[daysBetween(TODAY, day)] ?? ['unlikely', 0.1];
      return { verdict, chance };
    };

  test('the first day checked is likely: that day, with the chance the engine found', async () => {
    const got = await checkedLaterDay(
      addDays(TODAY, 100),
      addDays(TODAY, 364),
      verdicts({ 100: ['likely', 0.83] }),
    );
    expect(got).toEqual({ day: addDays(TODAY, 100), chance: 0.83 });
  });

  test('uncertain or unlikely: a week later, checked again', async () => {
    const got = await checkedLaterDay(
      addDays(TODAY, 100),
      addDays(TODAY, 364),
      verdicts({ 100: ['uncertain', 0.6], 107: ['unlikely', 0.25], 114: ['likely', 0.74] }),
    );
    expect(got).toEqual({ day: addDays(TODAY, 114), chance: 0.74 });
  });

  test('none likely within the horizon: none offered', async () => {
    const checked: number[] = [];
    const got = await checkedLaterDay(addDays(TODAY, 340), addDays(TODAY, 364), async (day) => {
      checked.push(daysBetween(TODAY, day));
      return { verdict: 'uncertain', chance: 0.6 };
    });
    expect(got).toBeNull();
    expect(checked).toEqual([340, 347, 354, 361]);
  });

  test('a start past the horizon: nothing checked, none offered', async () => {
    const check = jest.fn();
    expect(await checkedLaterDay(addDays(TODAY, 365), addDays(TODAY, 364), check)).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
