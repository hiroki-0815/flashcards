// explain-plan v1 rules (docs/api/explain-plan.md). Gemini and the rate-limit counter are fakes.
// Expectations come from the M4.4 requirements: a reaction to the learner's situation that names
// no value at all (the app's lines carry every number, decision and reason); no promises;
// nothing called saved, decided or changed; nothing the engine's facts contradict (an unlikely deadline
// called reachable, more time said to help when the engine found it doesn't, provisional
// estimates presented as the learner's own); no question (the app asks); the learner's language;
// its own limits, not the learner's daily allowance.
import { assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import { GeminiError, type GeminiJsonRequest } from '../_shared/gemini.ts';
import type { Caller } from '../_shared/withAuth.ts';
import type { ConsumeRateLimit } from '../ping/core.ts';
import { checkExplanation, type ExplainRequest, explainPlan, isEvaluator, LIMITS, MAX_TEXT, MODEL } from './core.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
const allow: ConsumeRateLimit = () => Promise.resolve(true);

const request = (overrides: Partial<ExplainRequest> = {}, plan: Partial<ExplainRequest['plan']> = {}) => ({
  version: 1 as const,
  replyLanguage: 'ja' as const,
  text: '早く終わらせたいけど、1日20分までしかできない',
  history: [{ from: 'coach' as const, text: '[folder 1]の120語ですね。' }],
  understood: [
    { type: 'preference' as const, preference: 'wantsToFinishSooner' as const },
    { type: 'set' as const, slot: 'limit' as const },
  ],
  preferences: [{ kind: 'wantsToFinishSooner' as const, by: 'learner' as const }],
  plan: {
    timeBy: 'default' as const,
    recommendation: 'efficient' as const,
    pace: 'fasterWithinLimit' as const,
    provisional: false,
    moreTimeHelps: true,
    changed: true,
    deadline: null,
    reasons: [],
    ...plan,
  },
  replaces: ['わかりました。'],
  following: [
    '1日20分までですね。',
    '早く進むペースは1日30分で、上限の20分を超えます。上限の中では、1日20分にすると多くの単語を早めに覚えられます。',
    '1日20分で、120語すべてを覚えるプランです。',
  ],
  next: 'proposal' as const,
  ...overrides,
});
const parsed = (overrides: Partial<ExplainRequest> = {}, plan: Partial<ExplainRequest['plan']> = {}) =>
  request(overrides, plan) as ExplainRequest;

async function run(text: unknown, body: unknown = request(), consume: ConsumeRateLimit = allow) {
  const seen: GeminiJsonRequest[] = [];
  const result = await explainPlan(caller, body, {
    apiKey: 'test-key',
    consume,
    generate: (r) => {
      seen.push(r);
      return Promise.resolve(text);
    },
  });
  return { result, seen };
}

const OK_JA = '早く終えたい気持ちと、使える時間が限られている事情、どちらもよくわかります。';

Deno.test('a reply that keeps the rules comes back', async () => {
  const { result } = await run({ text: OK_JA });
  assertEquals(result.text, OK_JA);
});

Deno.test('no value of any kind: no number, no reference (the app names every value)', () => {
  for (const text of [
    '1日20分までという事情を大事にしました。', // a figure
    '1日{{limit}}までという事情を大事にしました。', // a reference
    '二週間ほど早くなります。', // kanji amount
    'これで半分ほど早まります。'.replace('半分', '九割'), // a share
    'You will finish about ten days sooner.', // a word number
    '{{plan}', // stray braces
  ]) {
    assertEquals(checkExplanation(text, parsed({ replyLanguage: text.startsWith('You') ? 'en' : 'ja' })), null, text);
  }
});

Deno.test('no promises, links or questions', () => {
  for (const text of [
    'このペースなら必ず覚えられます。',
    'これで絶対に忘れません。',
    'この時間でよろしいですか？',
    '詳しくは https://example.com をどうぞ。',
  ]) {
    assertEquals(checkExplanation(text, parsed()), null, text);
  }
});

Deno.test('nothing is called saved, set or decided before the learner confirms', () => {
  for (const text of ['この時間で設定しました。', 'プランを保存しました。', 'これで決定です。', 'この設定でも進められます。']) {
    assertEquals(checkExplanation(text, parsed()), null, text);
  }
  const en = parsed({ replyLanguage: 'en' });
  assertEquals(checkExplanation("You're all set for every day.", en), null);
  assertEquals(checkExplanation('I have saved your plan.', en), null);
});

Deno.test('nothing is said to be adjusted or changed (the app says what changed)', () => {
  assertEquals(checkExplanation('お忙しくなるとのことなので、プランを調整しました。', parsed({}, { changed: false })), null);
  assertEquals(checkExplanation('上限に合わせて変更しました。', parsed()), null);
  assertEquals(checkExplanation('I adjusted the plan for your commute.', parsed({ replyLanguage: 'en' })), null);
  // A reaction to their situation is what it is for.
  assertEquals(
    checkExplanation('来月から忙しくなる前に、できるだけ進めておきたいのですね。', parsed()),
    '来月から忙しくなる前に、できるだけ進めておきたいのですね。',
  );
});

Deno.test('a deadline that is not likely is never called reachable', () => {
  const unlikely = parsed({}, { deadline: { likelihood: 'unlikely', reason: 'time' }, pace: 'limit' });
  assertEquals(checkExplanation('この時間でも期限に間に合います。', unlikely), null);
  const en = parsed({ replyLanguage: 'en' }, { deadline: { likelihood: 'possible', reason: 'time' } });
  assertEquals(checkExplanation("You're on track for your deadline.", en), null);
  // A likely deadline may be called reachable.
  const likely = parsed({}, { deadline: { likelihood: 'likely', reason: null } });
  assertEquals(checkExplanation('この時間なら期限に間に合う見込みです。', likely), 'この時間なら期限に間に合う見込みです。');
  // Saying it is hard is fine.
  assertEquals(
    checkExplanation('上限を守ると、期限は厳しくなります。', unlikely),
    '上限を守ると、期限は厳しくなります。',
  );
});

Deno.test('more time is never said to help when the engine found it does not', () => {
  const none = parsed({ replyLanguage: 'en' }, { moreTimeHelps: false, pace: 'notFasterWithinLimit' });
  assertEquals(checkExplanation('More time a day would get you there sooner.', none), null);
  assertEquals(checkExplanation('時間を増やせばもっと早く覚えられます。', parsed({}, { moreTimeHelps: false })), null);
  // When the engine found it does, it may be said.
  const helps = parsed({ replyLanguage: 'en' });
  assertEquals(
    checkExplanation('More time a day would get most words memorized sooner.', helps),
    'More time a day would get most words memorized sooner.',
  );
});

Deno.test('provisional estimates are never presented as the learner\'s own record', () => {
  const provisional = parsed({ replyLanguage: 'en' }, { provisional: true });
  assertEquals(checkExplanation('Based on your reviews, this pace suits you.', provisional), null);
  assertEquals(checkExplanation('あなたの記録から見ると、このペースが合っています。', parsed({}, { provisional: true })), null);
  // With the learner's own record, it may be said.
  assertEquals(
    checkExplanation('Based on your reviews, this pace suits you.', parsed({ replyLanguage: 'en' })),
    'Based on your reviews, this pace suits you.',
  );
});

Deno.test('the reply is in the learner\'s language and not too long', () => {
  assertEquals(checkExplanation('I kept it within your limit.', parsed()), null);
  assertEquals(checkExplanation('上限の中にしました。', parsed({ replyLanguage: 'en' })), null);
  assertEquals(checkExplanation('あ'.repeat(MAX_TEXT + 1), parsed()), null);
  assertEquals(checkExplanation('   ', parsed()), null);
});

Deno.test('a reply that breaks a rule comes back as null, without details, not as an error', async () => {
  const { result } = await run({ text: '1日20分で決定しました。' });
  assertEquals(result, { version: 1, text: null, usage: null });
});

Deno.test('refusal details (rule, words) only for an authorized evaluation', async () => {
  const result = await explainPlan(caller, request(), {
    apiKey: 'k',
    consume: allow,
    diagnostics: true,
    generate: () => Promise.resolve({ text: 'プランを確定しました。' }),
  });
  assertEquals(result.refused, { rule: 'settled', text: 'プランを確定しました。' });
  const secret = 'e'.repeat(40);
  assertEquals(isEvaluator(secret, secret), true);
  assertEquals(isEvaluator('e'.repeat(39), secret), false);
  assertEquals(isEvaluator(null, secret), false);
  // No secret set, or one too short: never.
  assertEquals(isEvaluator('anything', undefined), false);
  assertEquals(isEvaluator('short', 'short'), false);
});

Deno.test('an answer of the wrong shape is ai/failed; Gemini unavailable is ai/unavailable', async () => {
  await assertRejects(() => run({ words: 'x' }), ApiError, 'ai/failed');
  await assertRejects(
    () =>
      explainPlan(caller, request(), {
        apiKey: 'k',
        consume: allow,
        generate: () => Promise.reject(new GeminiError('unavailable', 'overloaded')),
      }),
    ApiError,
    'ai/unavailable',
  );
});

Deno.test('the request is strict: no folder names, no unknown fields, values in range', async () => {
  for (const body of [
    { ...request(), folderNames: ['駅前'] },
    { ...request(), facts: [{ id: 'plan', minutes: 20 }] }, // no values are sent for the words
    { ...request(), understood: [] },
    { ...request(), replaces: ['x'.repeat(401)] },
    { ...request(), version: 2 },
    { ...request(), plan: { ...request().plan, minutesShown: 10 } },
  ]) {
    await assertRejects(() => run({ text: OK_JA }, body), ApiError, 'request/invalid');
  }
});

Deno.test('its own limits, apart from the learner\'s allowance (interpret-goal counts turns)', async () => {
  const buckets: string[] = [];
  const counting: ConsumeRateLimit = (_c, bucket) => {
    buckets.push(bucket);
    return Promise.resolve(true);
  };
  await run({ text: OK_JA }, request(), counting);
  assertEquals(buckets, [LIMITS.perMinute.bucket, LIMITS.perDay.bucket]);
  assertEquals(buckets.some((b) => b.startsWith('interpret-goal')), false);
  // Above the allowance of turns (interpret-goal: 30 a day), so a learner never reaches it.
  assertEquals(LIMITS.perDay.maxCalls > 30, true);
  const refuse: ConsumeRateLimit = () => Promise.resolve(false);
  await assertRejects(() => run({ text: OK_JA }, request(), refuse), ApiError, 'rate/limited');
});

Deno.test('an invalid request is refused before any limit is used', async () => {
  let used = 0;
  const counting: ConsumeRateLimit = () => {
    used += 1;
    return Promise.resolve(true);
  };
  await assertRejects(() => run({ text: OK_JA }, { version: 1 }, counting), ApiError, 'request/invalid');
  assertEquals(used, 0);
});

Deno.test('the prompt carries the lines that follow (the app\'s decision and reason) and the role', async () => {
  const { seen } = await run({ text: OK_JA });
  const [call] = seen;
  assertStringIncludes(call.prompt, '1日20分で、120語すべてを覚えるプランです。');
  assertStringIncludes(call.prompt, '上限の中では、1日20分にすると');
  assertStringIncludes(call.system, 'No question');
  assertStringIncludes(call.system, 'Do NOT state, explain, justify or reinterpret');
  assertStringIncludes(call.system, 'never invent a circumstance');
});

Deno.test('production: its model and prompt; the evaluation\'s model and rich variant only when passed', async () => {
  const seen: GeminiJsonRequest[] = [];
  const generate = (r: GeminiJsonRequest) => {
    seen.push(r);
    return Promise.resolve({ text: OK_JA });
  };
  await explainPlan(caller, request(), { apiKey: 'k', consume: allow, generate });
  assertEquals(seen[0].model, MODEL);
  assertStringIncludes(seen[0].system, 'Do NOT state, explain, justify or reinterpret');
  await explainPlan(caller, request(), { apiKey: 'k', consume: allow, generate, model: 'gemini-3.6-flash', variant: 'rich' });
  assertEquals(seen[1].model, 'gemini-3.6-flash');
  assertStringIncludes(seen[1].system, 'using ONLY the reasons the lines in "following" give');
  // The rich variant keeps every check: a change claim is still refused.
  const changed = await explainPlan(caller, request(), {
    apiKey: 'k',
    consume: allow,
    variant: 'rich',
    generate: () => Promise.resolve({ text: '早く終えたいのですね。上限に合わせて調整しました。' }),
  });
  assertEquals(changed.text, null);
});
