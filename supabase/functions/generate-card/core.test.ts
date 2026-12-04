// generate-card rules (docs/api/generate-card.md). Gemini and the rate-limit counter are
// fakes; the counter itself is tested against the database (supabase/tests).
import { assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import { GeminiError, type GeminiJsonRequest } from '../_shared/gemini.ts';
import type { Caller } from '../_shared/withAuth.ts';
import type { ConsumeRateLimit } from '../ping/core.ts';
import { buildPrompt, generateCard, LIMITS, MODEL } from './core.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
const allow: ConsumeRateLimit = () => Promise.resolve(true);

const kaisatsu = {
  reading: 'かいさつ',
  meaning: 'ticket gate',
  examples: [
    {
      sentence: '改札で待っています。',
      reading: 'かいさつでまっています。',
      translation: "I'm waiting at the ticket gate.",
    },
    { sentence: '改札を通ります。', reading: 'かいさつをとおります。', translation: 'I go through the ticket gate.' },
  ],
  nuance: 'The gate at a train station.',
};

function deps(answer: unknown = kaisatsu, overrides: Partial<Parameters<typeof generateCard>[2]> = {}) {
  const sent: GeminiJsonRequest[] = [];
  return {
    sent,
    deps: {
      apiKey: 'key',
      consume: allow,
      generate: (request: GeminiJsonRequest) => {
        sent.push(request);
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
      ...overrides,
    },
  };
}

async function codeOf(promise: Promise<unknown>) {
  const error = await assertRejects(() => promise, ApiError);
  return error.code;
}

Deno.test('a Japanese word gets its reading, English meaning, examples and nuance', async () => {
  const { deps: d } = deps();
  assertEquals(await generateCard(caller, { term: '改札', language: 'ja' }, d), kaisatsu);
});

Deno.test('the term is trimmed and sent as data, with the pinned model and a 1–3 example schema', async () => {
  const { deps: d, sent } = deps();
  await generateCard(caller, { term: '  改札 ', language: 'ja' }, d);
  assertEquals(sent[0].model, MODEL);
  assertEquals(JSON.parse(sent[0].prompt), { term: '改札' });
  const examples = (sent[0].schema.properties as Record<string, Record<string, number>>).examples;
  assertEquals([examples.minItems, examples.maxItems], [1, 3]);
});

Deno.test('learning Japanese: explanations in English; learning English: in Japanese', () => {
  const ja = buildPrompt({ term: '改札', language: 'ja' }).system;
  assertStringIncludes(ja, 'learner of Japanese');
  assertStringIncludes(ja, 'explanation and translation in English');
  const en = buildPrompt({ term: 'ticket gate', language: 'en' }).system;
  assertStringIncludes(en, 'learner of English');
  assertStringIncludes(en, 'explanation and translation in Japanese');
});

Deno.test('learning English: the reading is always null, whatever the AI returns', async () => {
  const { deps: d } = deps({ ...kaisatsu, reading: 'tíkɪt' });
  const result = await generateCard(caller, { term: 'ticket gate', language: 'en' }, d);
  assertEquals(result.reading, null);
});

Deno.test('a reading the learner typed is kept and passed to the AI', async () => {
  const { deps: d, sent } = deps({ ...kaisatsu, reading: 'かいさつぐち' });
  const result = await generateCard(caller, { term: '改札', language: 'ja', reading: ' かいさつ ' }, d);
  assertEquals(result.reading, 'かいさつ');
  assertEquals(JSON.parse(sent[0].prompt), { term: '改札', reading: 'かいさつ' });
  assertStringIncludes(sent[0].system, 'use exactly that one');
});

Deno.test('an AI "reading" still containing kanji is dropped (null), the rest kept', async () => {
  const { deps: d } = deps({ ...kaisatsu, reading: '改さつ' });
  const result = await generateCard(caller, { term: '改札', language: 'ja' }, d);
  assertEquals(result.reading, null);
  assertEquals(result.meaning, 'ticket gate');
});

Deno.test('an empty nuance or reading becomes null', async () => {
  const { deps: d } = deps({ ...kaisatsu, reading: '', nuance: '  ' });
  const result = await generateCard(caller, { term: 'カメラ', language: 'ja' }, d);
  assertEquals([result.reading, result.nuance], [null, null]);
});

Deno.test('a full sentence (up to 200 characters) is accepted', async () => {
  const { deps: d } = deps();
  const sentence = '次の駅で乗り換えてください。'.repeat(14).slice(0, 200);
  await generateCard(caller, { term: sentence, language: 'ja' }, d);
});

Deno.test('invalid requests: request/invalid, and Gemini is not called', async () => {
  const bad = [
    null,
    'text',
    {},
    { term: '   ', language: 'ja' },
    { term: 'x'.repeat(201), language: 'ja' },
    { term: '改札', language: 'fr' },
    { term: '改札' },
    { term: 42, language: 'ja' },
    { term: '改札', language: 'ja', reading: 'か'.repeat(201) },
  ];
  for (const body of bad) {
    const { deps: d, sent } = deps();
    assertEquals(await codeOf(generateCard(caller, body, d)), 'request/invalid');
    assertEquals(sent.length, 0);
  }
});

Deno.test('over the per-minute or per-day limit: rate/limited, and Gemini is not called', async () => {
  for (const refused of [LIMITS.perMinute.bucket, LIMITS.perDay.bucket]) {
    const consume: ConsumeRateLimit = (_c, bucket) => Promise.resolve(bucket !== refused);
    const { deps: d, sent } = deps(kaisatsu, { consume });
    assertEquals(await codeOf(generateCard(caller, { term: '改札', language: 'ja' }, d)), 'rate/limited');
    assertEquals(sent.length, 0);
  }
});

Deno.test('limits are 10 per minute and 100 per day', async () => {
  const seen: unknown[] = [];
  const consume: ConsumeRateLimit = (_c, bucket, max, seconds) => {
    seen.push([bucket, max, seconds]);
    return Promise.resolve(true);
  };
  const { deps: d } = deps(kaisatsu, { consume });
  await generateCard(caller, { term: '改札', language: 'ja' }, d);
  assertEquals(seen, [['generate-card', 10, 60], ['generate-card:day', 100, 86_400]]);
});

Deno.test('Gemini overloaded or out of quota: ai/unavailable; refused: ai/failed', async () => {
  const unavailable = deps(new GeminiError('unavailable', 'http 429')).deps;
  assertEquals(await codeOf(generateCard(caller, { term: '改札', language: 'ja' }, unavailable)), 'ai/unavailable');
  const failed = deps(new GeminiError('failed', 'prompt blocked')).deps;
  assertEquals(await codeOf(generateCard(caller, { term: '改札', language: 'ja' }, failed)), 'ai/failed');
});

Deno.test('an answer that breaks the rules: ai/failed', async () => {
  const broken = [
    { ...kaisatsu, meaning: '' },
    { ...kaisatsu, meaning: 'x'.repeat(121) },
    { ...kaisatsu, examples: [] },
    { ...kaisatsu, examples: Array(4).fill(kaisatsu.examples[0]) },
    { ...kaisatsu, examples: [{ sentence: '改札で。', translation: '' }] },
    { ...kaisatsu, nuance: 'x'.repeat(301) },
    { meaning: 'ticket gate' },
    'ticket gate',
  ];
  for (const answer of broken) {
    const { deps: d } = deps(answer);
    assertEquals(await codeOf(generateCard(caller, { term: '改札', language: 'ja' }, d)), 'ai/failed');
  }
});

Deno.test('no Gemini key on the server: an unexpected error (500), not a call', async () => {
  const { deps: d, sent } = deps(kaisatsu, { apiKey: undefined });
  await assertRejects(() => generateCard(caller, { term: '改札', language: 'ja' }, d), Error, 'GEMINI_API_KEY');
  assertEquals(sent.length, 0);
});

Deno.test('Japanese examples keep their hiragana reading; a reading still in kanji becomes null', async () => {
  const answer = {
    ...kaisatsu,
    examples: [
      { sentence: '改札で待つ。', reading: 'かいさつでまつ。', translation: 'Wait at the gate.' },
      { sentence: '改札を通る。', reading: '改札をとおる。', translation: 'Go through the gate.' },
      { sentence: '改札です。', reading: '', translation: "It's the gate." },
    ],
  };
  const { deps: d } = deps(answer);
  const result = await generateCard(caller, { term: '改札', language: 'ja' }, d);
  assertEquals(result.examples.map((e) => e.reading), ['かいさつでまつ。', null, null]);
});

Deno.test('an answer without example readings is still accepted (readings null)', async () => {
  const answer = {
    ...kaisatsu,
    examples: [{ sentence: '改札で待つ。', translation: 'Wait at the gate.' }],
  };
  const { deps: d } = deps(answer);
  const result = await generateCard(caller, { term: '改札', language: 'ja' }, d);
  assertEquals(result.examples, [{ sentence: '改札で待つ。', reading: null, translation: 'Wait at the gate.' }]);
});

Deno.test('learning English: example readings are always null', async () => {
  const answer = {
    ...kaisatsu,
    examples: [{ sentence: 'Take off your shoes.', reading: 'ていく', translation: '靴を脱いで。' }],
  };
  const { deps: d } = deps(answer);
  const result = await generateCard(caller, { term: 'take off', language: 'en' }, d);
  assertEquals(result.examples[0].reading, null);
});

Deno.test('the prompt asks for example readings in hiragana only when learning Japanese', () => {
  const ja = buildPrompt({ term: '改札', language: 'ja' }).system;
  assertStringIncludes(ja, 'whole sentence in hiragana with a space between words');
  assertStringIncludes(ja, 'particles');
  assertStringIncludes(buildPrompt({ term: 'gate', language: 'en' }).system, 'empty "reading"');
});
