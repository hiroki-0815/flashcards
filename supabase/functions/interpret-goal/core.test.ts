// interpret-goal v4 rules (docs/api/interpret-goal.md). Gemini and the rate-limit counter are
// fakes; expectations come from the spec: only what the text gives, never folders, no
// guessed or out-of-range dates, "no limit" and "no reminders" kept apart from "not mentioned".
import { assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import { GeminiError, type GeminiJsonRequest } from '../_shared/gemini.ts';
import type { Caller } from '../_shared/withAuth.ts';
import type { ConsumeRateLimit } from '../ping/core.ts';
import { addDays, interpretGoal, type Interpretation, isDay, LIMITS, MODEL } from './core.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
const allow: ConsumeRateLimit = () => Promise.resolve(true);

const TODAY = '2026-12-05'; // a Saturday
const request = (overrides: Record<string, unknown> = {}) => ({
  language: 'ja',
  today: TODAY,
  asking: 'deadline',
  known: {},
  text: 'before my trip next Friday',
  ...overrides,
});
/** Gemini's answer: nothing mentioned unless overridden. */
const answer = (overrides: Record<string, unknown> = {}) => ({
  deadline: '',
  minutes: -1,
  remindersMentioned: false,
  reminderTimes: [],
  understood: true,
  intent: 'answer',
  topic: 'none',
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
// v4 requests get v4 answers (v5 has its own tests, turn.test.ts).
const run = (ai: unknown, body: unknown = request()) =>
  interpretGoal(caller, body, deps(ai).deps) as Promise<Interpretation>;
async function codeOf(promise: Promise<unknown>) {
  return (await assertRejects(() => promise, ApiError)).code;
}

Deno.test('only what the text gives comes back', async () => {
  assertEquals(await run(answer({ deadline: '2026-12-11' })), { change: { deadline: '2026-12-11' }, understood: true, intent: 'answer' });
});

Deno.test('several answers and corrections at once', async () => {
  const result = await run(answer({ deadline: '2026-12-25', minutes: 20, remindersMentioned: true, reminderTimes: ['07:30'] }));
  assertEquals(result.change, { deadline: '2026-12-25', minutes: 20, reminderTimes: ['07:30'] });
});

Deno.test('folders never come back, even if the AI returns some', async () => {
  assertEquals(await run(answer({ placeIds: ['library'] })), { change: {}, understood: false, intent: 'unclear' });
  assertEquals((await run(answer({ placeIds: ['library'], minutes: 15 }))).change, { minutes: 15 });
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
  assertEquals(await run(answer({ remindersMentioned: true, reminderTimes: [] })), { change: { reminderTimes: [] }, understood: true, intent: 'answer' });
  assertEquals(await run(answer({ remindersMentioned: true, reminderTimes: ['evening'] })), { change: {}, understood: false, intent: 'unclear' });
});

Deno.test('nothing usable, or the AI says it did not understand: understood false and no change', async () => {
  assertEquals(await run(answer()), { change: {}, understood: false, intent: 'unclear' });
  assertEquals(await run(answer({ deadline: '2026-12-11', understood: false })), { change: {}, understood: false, intent: 'unclear' });
});

Deno.test('the prompt gives today with its weekday, the range, the open question; the data apart', async () => {
  const { deps: d, sent } = deps(answer({ deadline: TODAY }));
  await interpretGoal(caller, request({ text: '  before the Osaka trip  ', asking: 'minutes', known: { deadline: '2026-12-20', minutes: null } }), d);
  assertEquals(sent[0].model, MODEL);
  assertStringIncludes(sent[0].system, 'Today is Saturday 2026-12-05');
  assertStringIncludes(sent[0].system, 'between 2026-12-05 and 2027-12-05');
  assertStringIncludes(sent[0].system, 'The coach just asked about: minutes.');
  const data = JSON.parse(sent[0].prompt);
  assertEquals(data.text, 'before the Osaka trip');
  assertEquals(data, { known: { deadline: '2026-12-20', minutes: null }, text: 'before the Osaka trip' });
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
    // Folders are chosen with buttons: their names and ids are never accepted.
    request({ places: [{ id: 'a', name: '駅', cards: 1 }] }),
    request({ known: { placeIds: ['a'] } }),
    request({ asking: 'places' }),
    request({ asking: 'weather' }),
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
    known: { deadline: '2026-12-20', minutes: null, reminderTimes: [] },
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
  assertEquals(await codeOf(run({ ...answer(), minutes: '10' })), 'ai/failed');
  assertEquals(await codeOf(run(null)), 'ai/failed');
  assertEquals(await codeOf(run(new GeminiError('failed', 'blocked'))), 'ai/failed');
  assertEquals(await codeOf(run(new GeminiError('unavailable', 'http 503'))), 'ai/unavailable');
});

Deno.test('dates: real calendar days only, leap years included', () => {
  assertEquals([isDay('2028-02-29'), isDay('2027-02-29'), isDay('2026-13-01'), isDay('2026-1-05')], [true, false, false, false]);
  assertEquals(addDays('2026-12-31', 1), '2027-01-01');
});

Deno.test('echoes of known answers are dropped, except for the question being asked', async () => {
  // Live check: the AI repeated a known answer; alone, that must not count as understood.
  const known = { deadline: '2026-12-20', minutes: 10, reminderTimes: [] };
  assertEquals(await run(answer({ minutes: 10 }), request({ asking: 'plan', known })), { change: {}, understood: false, intent: 'unclear' });
  assertEquals(
    (await run(answer({ deadline: '2026-12-25', minutes: 10, remindersMentioned: true }), request({ asking: 'plan', known }))).change,
    { deadline: '2026-12-25' },
  );
  // Asked about the deadline and the learner says the same day again: that is an answer.
  assertEquals((await run(answer({ deadline: '2026-12-20' }), request({ asking: 'deadline', known }))).change, { deadline: '2026-12-20' });
  // "No limit" and "no reminders" are known values too.
  const none = { ...known, minutes: null };
  assertEquals(await run(answer({ minutes: 0 }), request({ asking: 'plan', known: none })), { change: {}, understood: false, intent: 'unclear' });
});

Deno.test('a question without values: only its topic; nothing changes, and older apps see "not understood"', async () => {
  assertEquals(await run(answer({ intent: 'question', topic: 'fsrs', minutes: 20 })), {
    change: {},
    understood: false,
    intent: 'question',
    topic: 'fsrs',
  });
  // A topic off the list is "other".
  assertEquals((await run(answer({ intent: 'question', topic: 'weather' }))).topic, 'other');
  assertEquals((await run(answer({ intent: 'question', topic: 'none' }))).topic, 'other');
});

Deno.test('a what-if keeps its checked values but is never "understood" (never applied as an answer)', async () => {
  assertEquals(await run(answer({ intent: 'hypothetical', minutes: 10 })), {
    change: { minutes: 10 },
    understood: false,
    intent: 'hypothetical',
  });
  // The same value as now is kept too ("is 10 minutes enough?" with 10 chosen).
  const known = { deadline: '2026-12-20', minutes: 10 };
  assertEquals((await run(answer({ intent: 'hypothetical', minutes: 10 }), request({ asking: 'plan', known }))).change, {
    minutes: 10,
  });
  // Values are checked as for answers: an invented date out of range is dropped.
  assertEquals(await run(answer({ intent: 'ambiguous', deadline: '2030-01-01', minutes: 999 })), {
    change: {},
    understood: false,
    intent: 'unclear',
  });
  assertEquals(await run(answer({ intent: 'ambiguous', deadline: '2026-12-20' })), {
    change: { deadline: '2026-12-20' },
    understood: false,
    intent: 'ambiguous',
  });
});

Deno.test('unclear text: nothing, even if the AI returned values', async () => {
  assertEquals(await run(answer({ intent: 'unclear', minutes: 20 })), { change: {}, understood: false, intent: 'unclear' });
});

Deno.test('an unknown intent is the wrong shape (ai/failed)', async () => {
  assertEquals(await codeOf(run(answer({ intent: 'chat' }))), 'ai/failed');
});

Deno.test('the prompt names the intents and topics and forbids invented numbers', async () => {
  const { deps: d, sent } = deps();
  await interpretGoal(caller, request(), d);
  for (const word of ['"hypothetical"', '"ambiguous"', 'hedged values', '"question"', '"fsrs"', '"missedDays"', 'never write numbers']) {
    assertStringIncludes(sent[0].system, word);
  }
  const schema = sent[0].schema as { required: string[] };
  assertEquals(schema.required.includes('intent') && schema.required.includes('topic'), true);
});


Deno.test('the model: production by default; another only when the evaluation names one', async () => {
  const plain = deps();
  await interpretGoal(caller, request(), plain.deps);
  assertEquals(plain.sent[0].model, MODEL);
  const compared = deps(answer(), { model: 'gemini-3.5-flash' });
  await interpretGoal(caller, request(), compared.deps);
  assertEquals(compared.sent[0].model, 'gemini-3.5-flash');
  // The model's own thinking unless the evaluation sets a level.
  assertEquals(plain.sent[0].thinkingLevel, undefined);
  const minimal = deps(answer(), { model: 'gemini-3.6-flash', thinking: 'minimal' });
  await interpretGoal(caller, request(), minimal.deps);
  assertEquals(minimal.sent[0].thinkingLevel, 'minimal');
});
