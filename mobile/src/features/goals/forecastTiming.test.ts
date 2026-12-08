// The developer timing screen's measurement (M2 step 1) runs the real engine end to end: a
// forecast that finds a date, a deadline check, a repeat that reuses every result, and the
// planning flow (P2).
import { timeCase } from './forecastTiming';

test('a timing case measures a real forecast and a reused deadline check', async () => {
  let started = 0;
  const result = await timeCase(
    { library: 60, goal: 30 },
    { start: () => started++, stop: () => 0 },
    // The weak records' plans run the same code as the planner's own engine tests; here they
    // would add year-long simulations to a smoke test.
    false,
  );
  expect(started).toBe(3); // the forecast, the check and the plan
  expect(result.likely).not.toBeNull();
  expect(result.checkSimulations).toBeGreaterThan(1);
  expect(result.totalMs).toBeGreaterThanOrEqual(0);
  expect(result.planSimulations).toBeGreaterThan(1);
  expect(result.planMinutes).toBeGreaterThan(0);
});
