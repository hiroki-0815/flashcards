// interpret-goal rules (docs/api/interpret-goal.md). Gemini and the rate-limit counter are fakes;
// expectations come from the spec: only known places, no guessed or out-of-range dates, what is
// missing decided by the server, at most 3 questions.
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
  replyLanguage: 'en',
  today: TODAY,
  places: [
    { id: 'library', name: 'All cards', cards: 240 },
    { id: 'inbox', name: 'Inbox', cards: 12 },
    { id: STATION, name: '駅', cards: 30 },
    { id: FOOD, name: 'Travel / 食べ物', cards: 40 },
  ],
  messages: [{ role: 'learner', text: 'the station words by the 20th, 15 minutes a day' }],
  ...overrides,
});
const answer = (overrides: Record<string, unknown> = {}) => ({
  placeIds: [STATION],
  deadline: '2026-12-20',
  minutesPerDay: 15,
  reminderTimes: [],
  question: '',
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

Deno.test('a complete goal becomes a draft with nothing missing', async () => {
  assertEquals(await run(answer()), {
    placeIds: [STATION],
    deadline: '2026-12-20',
    minutesPerDay: 15,
    reminderTimes: [],
    missing: [],
    question: null,
  });
});

Deno.test('invented place ids are dropped; if none is left, places are missing', async () => {
  assertEquals((await run(answer({ placeIds: ['made-up', STATION] }))).placeIds, [STATION]);
  const draft = await run(answer({ placeIds: ['made-up'] }));
  assertEquals(draft.placeIds, []);
  assertEquals(draft.missing, ['places']);
});

Deno.test('places come once each, in the app\'s order, and all cards stands alone', async () => {
  assertEquals((await run(answer({ placeIds: [FOOD, STATION, FOOD, ' inbox '] }))).placeIds, ['inbox', STATION, FOOD]);
  assertEquals((await run(answer({ placeIds: [STATION, 'library'] }))).placeIds, ['library']);
});

Deno.test('no date given means the deadline is missing, and the question is passed on', async () => {
  const draft = await run(answer({ deadline: '', question: ' By when do you want to learn them? ' }));
  assertEquals(draft.deadline, null);
  assertEquals(draft.missing, ['deadline']);
  assertEquals(draft.question, 'By when do you want to learn them?');
});

Deno.test('a deadline before today, more than 365 days ahead, or not a real date is dropped', async () => {
  for (const deadline of ['2026-12-04', addDays(TODAY, 366), '2027-02-30', '20th', '2026-12-20T00:00']) {
    assertEquals((await run(answer({ deadline }))).deadline, null, deadline);
  }
  assertEquals((await run(answer({ deadline: TODAY }))).deadline, TODAY);
  assertEquals((await run(answer({ deadline: addDays(TODAY, 365) }))).deadline, '2027-12-05');
});

Deno.test('both missing are both listed', async () => {
  assertEquals((await run(answer({ placeIds: [], deadline: '' }))).missing, ['places', 'deadline']);
});

Deno.test('minutes: whole numbers 1–240 only; 0 means not given', async () => {
  for (const [given, kept] of [[0, null], [1, 1], [240, 240], [241, null], [-5, null], [12.5, null]]) {
    assertEquals((await run(answer({ minutesPerDay: given }))).minutesPerDay, kept, String(given));
  }
});

Deno.test('reminder times: valid HH:MM only, each once, sorted, at most 3', async () => {
  const draft = await run(answer({ reminderTimes: ['21:00', '7:30', '07:30', '24:00', 'evening', '07:30', '12:00', '18:00'] }));
  assertEquals(draft.reminderTimes, ['07:30', '12:00', '18:00']);
});

Deno.test('after 3 questions there is no fourth, even if the AI asks one', async () => {
  const messages = [
    { role: 'learner', text: 'I want to study' },
    { role: 'assistant', text: 'Which words?' },
    { role: 'learner', text: 'station' },
    { role: 'assistant', text: 'By when?' },
    { role: 'learner', text: 'soon' },
    { role: 'assistant', text: 'Which day exactly?' },
    { role: 'learner', text: 'not sure' },
  ];
  const draft = await run(answer({ deadline: '', question: 'Could you pick a day?' }), request({ messages }));
  assertEquals(draft.question, null);
  assertEquals(draft.missing, ['deadline']);
});

Deno.test('the prompt gives today with its weekday, the range, the questions asked, and the data apart', async () => {
  const { deps: d, sent } = deps();
  const messages = [
    { role: 'learner', text: 'station words' },
    { role: 'assistant', text: 'By when?' },
    { role: 'learner', text: ' Friday ' },
  ];
  await interpretGoal(caller, request({ messages }), d);
  assertEquals(sent[0].model, MODEL);
  assertStringIncludes(sent[0].system, 'Today is Saturday 2026-12-05');
  assertStringIncludes(sent[0].system, 'between 2026-12-05 and 2027-12-05');
  assertStringIncludes(sent[0].system, 'You have asked 1 of at most 3 questions');
  assertStringIncludes(sent[0].system, 'question in English');
  const data = JSON.parse(sent[0].prompt);
  assertEquals(data.conversation.at(-1), { role: 'learner', text: 'Friday' });
  assertEquals(data.places.length, 4);
  assertEquals(sent[0].system.includes('Friday'), true); // the rules mention Friday as an example only
  assertEquals(sent[0].system.includes('station words'), false); // the learner's text is never in the instructions
});

Deno.test('a Japanese app gets its question in Japanese', async () => {
  const { deps: d, sent } = deps();
  await interpretGoal(caller, request({ replyLanguage: 'ja' }), d);
  assertStringIncludes(sent[0].system, 'question in Japanese');
});

Deno.test('invalid requests are refused before any AI call or rate count', async () => {
  const bad = [
    null,
    request({ language: 'fr' }),
    request({ replyLanguage: 'de' }),
    request({ today: '2026-02-30' }),
    request({ today: '5 Dec' }),
    request({ places: [] }),
    request({ places: [{ id: 'a', name: 'A', cards: 1 }, { id: 'a', name: 'B', cards: 2 }] }),
    request({ places: [{ id: 'a', name: '  ', cards: 1 }] }),
    request({ places: [{ id: 'a', name: 'A', cards: -1 }] }),
    request({ places: Array.from({ length: 201 }, (_, i) => ({ id: `f${i}`, name: 'x', cards: 1 })) }),
    request({ messages: [] }),
    request({ messages: [{ role: 'assistant', text: 'Hi' }, { role: 'learner', text: 'x' }] }),
    request({ messages: [{ role: 'learner', text: 'a' }, { role: 'assistant', text: 'b' }] }),
    request({ messages: [{ role: 'learner', text: 'a' }, { role: 'learner', text: 'b' }] }),
    request({ messages: [{ role: 'learner', text: '   ' }] }),
    request({ messages: [{ role: 'learner', text: 'あ'.repeat(501) }] }),
    request({
      messages: Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'learner', text: 'x' })),
    }),
  ];
  for (const body of bad) {
    let counted = 0;
    const { deps: d, sent } = deps(answer(), { consume: () => (counted++, Promise.resolve(true)) });
    assertEquals(await codeOf(interpretGoal(caller, body, d)), 'request/invalid', JSON.stringify(body)?.slice(0, 80));
    assertEquals([sent.length, counted], [0, 0]);
  }
});

Deno.test('500 characters and 7 messages are still fine', async () => {
  const messages = Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'learner', text: 'あ'.repeat(500) }));
  assertEquals((await run(answer(), request({ messages }))).placeIds, [STATION]);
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
