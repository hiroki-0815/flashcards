// The developer timing screen's measurement (M2 step 1) runs the real engine end to end: a
// forecast that finds a date, a deadline check, and a repeat that reuses every result.
import { timeCase } from './forecastTiming';

test('a timing case measures a real forecast and a reused deadline check', async () => {
  let started = 0;
  const result = await timeCase(
    { library: 60, goal: 30 },
    { start: () => started++, stop: () => 0 },
  );
  expect(started).toBe(2); // the forecast and the check
  expect(result.likely).not.toBeNull();
  expect(result.checkSimulations).toBeGreaterThan(1);
  expect(result.totalMs).toBeGreaterThanOrEqual(0);
});
