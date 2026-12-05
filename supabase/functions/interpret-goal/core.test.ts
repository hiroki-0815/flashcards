// interpret-goal v2 rules (docs/api/interpret-goal.md). Gemini and the rate-limit counter are
// fakes; expectations come from the spec: only what the text gives, only known places, no
// guessed or out-of-range dates, "no limit" and "no reminders" kept apart from "not mentioned".
import { assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import { GeminiError, type GeminiJsonRequest } from '../_shared/gemini.ts';
import type { Caller } from '../_shared/withAuth.ts';
import type { ConsumeRateLimit } from '../ping/core.ts';
import { addDays, interpretGoal, isDay, LIMITS, MODEL } from './core.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
const allow: ConsumeRateLimit = () => Promise.resolve(true);

const TODAY = '2026-12-05'; // a Saturday
const STATION = '0f8c-station';
const FOOD = '77aa-food';
const request = (overrides: Record<string, unknown> = {}) => ({
  language: 'ja',
  today: TODAY,
  places: [
    { id: 'library', name: 'All cards', cards: 240 },
    { id: 'inbox', name: 'Inbox', cards: 12 },
    { id: STATION, name: 'Travel / 駅', cards: 30 },
    { id: FOOD, name: 'Travel / 食べ物', cards: 40 },
  ],
  asking: 'deadline',
  known: { placeIds: [STATION] },
  text: 'before my trip next Friday',
  ...overrides,
});
/** Gemini's answer: nothing mentioned unless overridden. */
const answer = (overrides: Record<string, unknown> = {}) => ({
  placeIds: [],
  deadline: '',
  minutes: -1,
  remindersMentioned: false,
  reminderTimes: [],
  understood: true,
  ...overrides,
});

function deps(ai: unknown = answer(), overrides: Partial<Parameters<typeof interpretGoal>[2]> = {}) {
  const sent: GeminiJsonRequest[] = [];
  return {
    sent,
    deps: {
      apiKey: 'key',
      consume: allow,
      generate: (r: GeminiJsonRequest) => {
        sent.push(r);
        return ai instanceof Error ? Promise.reject(ai) : Promise.resolve(ai);
      },
      ...overrides,
    },
  };
}
const run = (ai: unknown, body: unknown = request()) => interpretGoal(caller, body, deps(ai).deps);
async function codeOf(promise: Promise<unknown>) {
  return (await assertRejects(() => promise, ApiError)).code;
}

Deno.test('only what the text gives comes back', async () => {
  assertEquals(await run(answer({ deadline: '2026-12-11' })), { change: { deadline: '2026-12-11' }, understood: true });
});

Deno.test('several answers and corrections at once', async () => {
  const result = await run(answer({ placeIds: [FOOD], deadline: '2026-12-25', minutes: 20 }));
  assertEquals(result.change, { placeIds: [FOOD], deadline: '2026-12-25', minutes: 20 });
});

Deno.test('places: known ids only, each once, in the app\'s order; all cards alone', async () => {
  assertEquals((await run(answer({ placeIds: [FOOD, 'made-up', STATION, FOOD] }))).change, { placeIds: [STATION, FOOD] });
  assertEquals((await run(answer({ placeIds: [STATION, ' library '] }))).change, { placeIds: ['library'] });
  assertEquals(await run(answer({ placeIds: ['made-up'] })), { change: {}, understood: false });
});

Deno.test('a deadline before today, over 365 days ahead or not a real date is left out', async () => {
  for (const deadline of ['2026-12-04', addDays(TODAY, 366), '2027-02-30', 'Friday', '2026-12-20T00:00']) {
    assertEquals((await run(answer({ deadline, minutes: 10 }))).change, { minutes: 10 }, deadline);
  }
  assertEquals((await run(answer({ deadline: TODAY }))).change, { deadline: TODAY });
  assertEquals((await run(answer({ deadline: addDays(TODAY, 365) }))).change, { deadline: '2027-12-05' });
});

Deno.test('minutes: 1–240 whole numbers; 0 means no limit (null); -1 or anything else is not mentioned', async () => {
  const cases: [number, number | null | undefined][] = [[0, null], [1, 1], [240, 240], [241, undefined], [-1, undefined], [-5, undefined], [12.5, undefined]];
  for (const [given, kept] of cases) {
    const { change } = await run(answer({ minutes: given, deadline: TODAY }));
    assertEquals(change.minutes, kept, String(given));
    assertEquals('minutes' in change, kept !== undefined, String(given));
  }
});

Deno.test('reminders: only when mentioned; valid times sorted, once each, at most 3', async () => {
  assertEquals((await run(answer({ remindersMentioned: false, reminderTimes: ['07:30'], deadline: TODAY }))).change, { deadline: TODAY });
  assertEquals(
    (await run(answer({ remindersMentioned: true, reminderTimes: ['21:00', '7:30', '07:30', '24:00', '12:00', '18:00'] }))).change,
    { reminderTimes: ['07:30', '12:00', '18:00'] },
  );
});

Deno.test('"no reminders" is an empty list, not "not mentioned"; invalid times alone are not understood', async () => {
  assertEquals(await run(answer({ remindersMentioned: true, reminderTimes: [] })), { change: { reminderTimes: [] }, understood: true });
  assertEquals(await run(answer({ remindersMentioned: true, reminderTimes: ['evening'] })), { change: {}, understood: false });
});

Deno.test('nothing usable, or the AI says it did not understand: understood false and no change', async () => {
  assertEquals(await run(answer()), { change: {}, understood: false });
  assertEquals(await run(answer({ deadline: '2026-12-11', understood: false })), { change: {}, understood: false });
});

Deno.test('the prompt gives today with its weekday, the range, the open question; the data apart', async () => {
  const { deps: d, sent } = deps(answer({ deadline: TODAY }));
  await interpretGoal(caller, request({ text: '  before the Osaka trip  ', asking: 'minutes', known: { placeIds: [STATION], minutes: null } }), d);
  assertEquals(sent[0].model, MODEL);
  assertStringIncludes(sent[0].system, 'Today is Saturday 2026-12-05');
  assertStringIncludes(sent[0].system, 'between 2026-12-05 and 2027-12-05');
  assertStringIncludes(sent[0].system, 'The coach just asked about: minutes.');
  const data = JSON.parse(sent[0].prompt);
  assertEquals(data.text, 'before the Osaka trip');
  assertEquals(data.known, { placeIds: [STATION], minutes: null });
  assertEquals(data.places.length, 4);
  assertEquals(sent[0].system.includes('Osaka'), false); // the learner's text is never in the instructions
});

Deno.test('with the plan on screen, the AI is told any answer may change', async () => {
  const { deps: d, sent } = deps(answer({ minutes: 20 }));
  await interpretGoal(caller, request({ asking: 'plan' }), d);
  assertStringIncludes(sent[0].system, 'the plan is shown; the learner may change anything');
});

Deno.test('invalid requests are refused before any AI call or rate count', async () => {
  const bad = [
    null,
    request({ language: 'fr' }),
    request({ today: '2026-02-30' }),
    request({ places: [] }),
    request({ places: [{ id: 'a', name: 'A', cards: 1 }, { id: 'a', name: 'B', cards: 2 }] }),
    request({ places: [{ id: 'a', name: ' ', cards: 1 }] }),
    request({ places: [{ id: 'a', name: 'A', cards: -1 }] }),
    request({ places: Array.from({ length: 201 }, (_, i) => ({ id: `f${i}`, name: 'x', cards: 1 })) }),
    request({ asking: 'weather' }),
    request({ known: { placeIds: ['not-in-places'] } }),
    request({ known: { deadline: '2026-13-01' } }),
    request({ known: { minutes: 0 } }),
    request({ known: { minutes: 241 } }),
    request({ known: { reminderTimes: ['7:30'] } }),
    request({ known: { reminderTimes: ['07:00', '08:00', '09:00', '10:00'] } }),
    request({ known: { finalCheck: true } }),
    request({ text: '   ' }),
    request({ text: 'あ'.repeat(501) }),
  ];
  for (const body of bad) {
    let counted = 0;
    const { deps: d, sent } = deps(answer(), { consume: () => (counted++, Promise.resolve(true)) });
    assertEquals(await codeOf(interpretGoal(caller, body, d)), 'request/invalid', JSON.stringify(body)?.slice(0, 100));
    assertEquals([sent.length, counted], [0, 0]);
  }
});

Deno.test('the edges that are allowed: 500 characters, all known answers, no limit, no reminders', async () => {
  const body = request({
    text: 'あ'.repeat(500),
    known: { placeIds: [STATION], deadline: '2026-12-20', minutes: null, reminderTimes: [] },
  });
  assertEquals((await run(answer({ minutes: 15 }), body)).change, { minutes: 15 });
});

Deno.test('over the per-minute or per-day limit is rate/limited, without calling the AI', async () => {
  for (const blocked of [LIMITS.perMinute.bucket, LIMITS.perDay.bucket]) {
    const { deps: d, sent } = deps(answer(), { consume: (_c, bucket) => Promise.resolve(bucket !== blocked) });
    assertEquals(await codeOf(interpretGoal(caller, request(), d)), 'rate/limited');
    assertEquals(sent.length, 0);
  }
  assertEquals([LIMITS.perMinute.maxCalls, LIMITS.perDay.maxCalls], [10, 30]);
});

Deno.test('an answer of the wrong shape is ai/failed; Gemini errors map to ai/failed or ai/unavailable', async () => {
  assertEquals(await codeOf(run({ placeIds: 'station' })), 'ai/failed');
  assertEquals(await codeOf(run(null)), 'ai/failed');
  assertEquals(await codeOf(run(new GeminiError('failed', 'blocked'))), 'ai/failed');
  assertEquals(await codeOf(run(new GeminiError('unavailable', 'http 503'))), 'ai/unavailable');
});

Deno.test('dates: real calendar days only, leap years included', () => {
  assertEquals([isDay('2028-02-29'), isDay('2027-02-29'), isDay('2026-13-01'), isDay('2026-1-05')], [true, false, false, false]);
  assertEquals(addDays('2026-12-31', 1), '2027-01-01');
});

Deno.test('echoes of known answers are dropped, except for the question being asked', async () => {
  // Live check: the AI repeated the known place; alone, that must not count as understood.
  const known = { placeIds: [STATION], deadline: '2026-12-20', minutes: 10, reminderTimes: [] };
  assertEquals(await run(answer({ placeIds: [STATION] }), request({ asking: 'plan', known })), { change: {}, understood: false });
  assertEquals(
    (await run(answer({ placeIds: [STATION], deadline: '2026-12-25', minutes: 10, remindersMentioned: true }), request({ asking: 'plan', known }))).change,
    { deadline: '2026-12-25' },
  );
  // Asked about the deadline and the learner says the same day again: that is an answer.
  assertEquals((await run(answer({ deadline: '2026-12-20' }), request({ asking: 'deadline', known }))).change, { deadline: '2026-12-20' });
  // "No limit" and "no reminders" are known values too.
  const none = { ...known, minutes: null };
  assertEquals(await run(answer({ minutes: 0 }), request({ asking: 'plan', known: none })), { change: {}, understood: false });
});
