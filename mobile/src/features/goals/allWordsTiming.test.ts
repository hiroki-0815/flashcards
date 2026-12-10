// The developer timing screen's all-word measurement (P4b) runs the real adaptive planner end to
// end: a recommendation with its period, less time, a deadline, and a repeat that reuses all.
import { timeAllWords } from './allWordsTiming';
import { getSimulationFsrs } from './memorization';

test('an all-word timing case runs the real recommendation and reuses it on repeat', async () => {
  let started = 0;
  const result = await timeAllWords(
    { label: 'small', words: 80, studiedShare: 0.25, library: 40 },
    { start: () => started++, stop: () => 0 },
  );
  expect(started).toBe(1);
  expect(result.minutes).not.toBeNull();
  expect(result.late).not.toBeNull();
  expect(result.forecasts).toBeGreaterThanOrEqual(2); // the hour and at least one shorter time
  expect(result.runs).toBeGreaterThanOrEqual(32);
  expect(['likely', 'unlikely', 'uncertain']).toContain(result.deadlineVerdict);
  // Everything reused: no new forecast on repeat.
  expect(result.repeatMs).toBeLessThan(result.recommendMs);
}, 120_000);

test('the lean FSRS timing gives the same plan as the library and restores the default', async () => {
  const gaps = { start: () => {}, stop: () => 0 };
  const c = { label: 'small', words: 80, studiedShare: 0.25, library: 40 };
  const now = new Date(2026, 11, 9, 8, 0); // the same moment for both: the same fuzz seeds
  const library = await timeAllWords(c, gaps, undefined, 'library', now);
  const lean = await timeAllWords(c, gaps, undefined, 'lean', now);
  expect(lean.fsrs).toBe('lean');
  expect([lean.minutes, lean.likely, lean.late, lean.runs, lean.runDays]).toEqual([
    library.minutes,
    library.likely,
    library.late,
    library.runs,
    library.runDays,
  ]);
  expect(getSimulationFsrs()).toBe('lean');
}, 120_000);
