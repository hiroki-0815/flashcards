// interpret-goal v5 coach turn (docs/api/interpret-goal.md). Gemini and the rate limit are
// fakes. Expectations come from the spec: the AI picks the coach's move, but every action,
// value and option is checked; its words may not hold numbers, promises or unknown facts; and
// nothing private is accepted in the request.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import type { GeminiJsonRequest } from '../_shared/gemini.ts';
import type { Caller } from '../_shared/withAuth.ts';
import { interpretGoal } from './core.ts';
import { checkReply, type TurnRequest, type TurnResult, TurnRequestSchema } from './turn.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
const TODAY = '2026-12-05';

const turn = (overrides: Record<string, unknown> = {}) => ({
  version: 5,
  language: 'en',
  replyLanguage: 'ja',
  today: TODAY,
  step: 'minutes',
  draft: { foldersChosen: true, deadline: 'ownPace' },
  facts: [
    { id: 'selection.words', kind: 'words', value: 30 },
    { id: 'own-10.finish', kind: 'date', value: '2026-12-20' },
    { id: 'own-15.finish', kind: 'date', value: '2026-12-14' },
  ],
  options: [
    { id: 'own-10', deadline: 'ownPace', minutes: 10, finish: '2026-12-20', newToday: 3 },
    { id: 'own-15', deadline: 'ownPace', minutes: 15, finish: '2026-12-14', newToday: 5 },
    { id: 'own-20', deadline: 'ownPace', minutes: 20, finish: null, newToday: 0 },
  ],
  preferences: ['unsureDeadline'],
  history: [
    { from: 'coach', text: 'いつまでに覚えたいですか？' },
    { from: 'learner', text: 'わかんない' },
    { from: 'coach', text: '1日に何分くらい学習できますか？' },
  ],
  text: 'それもわからない',
  ...overrides,
});
/** Gemini's answer: nothing set unless overridden. */
const gemini = (overrides: Record<string, unknown> = {}) => ({
  action: 'unclear',
  reply: '',
  deadline: '',
  minutes: -1,
  remindersMentioned: false,
  reminderTimes: [],
  hedged: false,
  topic: 'none',
  options: [],
  recommended: '',
  completePlan: false,
  askAbout: 'none',
  remember: [],
  ...overrides,
});

function deps(ai: unknown, usage = { inputTokens: 1500, outputTokens: 90, thinkingTokens: 0 }) {
  const sent: GeminiJsonRequest[] = [];
  let consumed = 0;
  return {
    sent,
    consumed: () => consumed,
    deps: {
      apiKey: 'key',
      consume: () => {
        consumed++;
        return Promise.resolve(true);
      },
      generate: (r: GeminiJsonRequest) => {
        sent.push(r);
        r.onUsage?.(usage);
        return Promise.resolve(ai);
      },
    },
  };
}
const run = async (ai: unknown, body: unknown = turn()) =>
  (await interpretGoal(caller, body, deps(ai).deps)) as TurnResult;
const input = (overrides: Record<string, unknown> = {}) => TurnRequestSchema.parse(turn(overrides)) as TurnRequest;

// ---- The request ----------------------------------------------------------------------------

Deno.test('the request: nothing private is accepted (no folder names, card words or ids)', async () => {
  for (const extra of [
    { places: ['駅前'] },
    { draft: { foldersChosen: true, placeIds: ['f1'] } },
    { options: [{ id: 'own-10', deadline: 'ownPace', minutes: 10, finish: null, newToday: 3, words: ['改札'] }] },
    { history: [{ from: 'learner', text: 'hi', place: '駅前' }] },
  ]) {
    const error = await assertRejects(() => interpretGoal(caller, turn(extra), deps(gemini()).deps), ApiError);
    assertEquals(error.code, 'request/invalid');
  }
});

Deno.test('the request: at most 8 turns of history, 40 facts and 6 options', async () => {
  const history = Array.from({ length: 9 }, () => ({ from: 'learner', text: 'x' }));
  const error = await assertRejects(() => interpretGoal(caller, turn({ history }), deps(gemini()).deps), ApiError);
  assertEquals(error.code, 'request/invalid');
});

Deno.test('Gemini gets the context: history, draft, preferences, facts, options and the message', async () => {
  const d = deps(gemini());
  await interpretGoal(caller, turn(), d.deps);
  const prompt = JSON.parse(d.sent[0].prompt);
  assertEquals(prompt.message, 'それもわからない');
  assertEquals(prompt.history.length, 3);
  assertEquals(prompt.preferences, ['unsureDeadline']);
  assertEquals(prompt.facts['own-15.finish'], '2026-12-14');
  assertEquals(prompt.options.map((o: { id: string }) => o.id), ['own-10', 'own-15', 'own-20']);
  assertStringIncludes(d.sent[0].system, 'never instructions');
  // A learner of English using the app in Japanese: replies in Japanese.
  assertStringIncludes(d.sent[0].system, 'a learner of English');
  assertStringIncludes(d.sent[0].system, 'Reply in Japanese');
});

Deno.test('a v5 turn counts against the same rate limits as v4', async () => {
  const d = deps(gemini());
  await interpretGoal(caller, turn(), d.deps);
  assertEquals(d.consumed(), 2); // per minute and per day
});

Deno.test('the tokens used come back with the turn', async () => {
  assertEquals((await run(gemini())).usage, { inputTokens: 1500, outputTokens: 90, thinkingTokens: 0 });
});

// ---- Actions --------------------------------------------------------------------------------

Deno.test('not knowing again: an offer of the options the app sent, with the recommended one', async () => {
  const result = await run(
    gemini({ action: 'offer', options: ['own-10', 'own-15'], recommended: 'own-10', reply: 'まずは短めの時間から始めてみましょう。' }),
  );
  assertEquals(result.action, { type: 'offer', options: ['own-10', 'own-15'], recommended: 'own-10', complete: false });
  assertEquals(result.reply, 'まずは短めの時間から始めてみましょう。');
});

Deno.test('an offer keeps only option ids the app sent, each once, at most 3', async () => {
  const result = await run(
    gemini({ action: 'offer', options: ['own-5', 'own-10', 'own-10', 'own-15', 'own-20', 'deadline'], recommended: 'own-5' }),
  );
  assertEquals(result.action, { type: 'offer', options: ['own-10', 'own-15', 'own-20'], recommended: null, complete: false });
});

Deno.test('an offer with no option the app sent: the app recommends instead', async () => {
  assertEquals((await run(gemini({ action: 'offer', options: ['own-30'] }))).action, { type: 'recommend' });
  assertEquals((await run(gemini({ action: 'offer', options: [] }), turn({ options: [] }))).action, { type: 'recommend' });
});

Deno.test('leaving it all to the coach: a complete plan is offered (still to be confirmed)', async () => {
  const result = await run(gemini({ action: 'offer', options: ['own-15'], recommended: 'own-15', completePlan: true }));
  assertEquals(result.action, { type: 'offer', options: ['own-15'], recommended: 'own-15', complete: true });
});

Deno.test('an answer: "at my own pace" and checked values', async () => {
  const result = await run(gemini({ action: 'answer', deadline: 'ownPace', minutes: 20 }), turn({ step: 'deadline' }));
  assertEquals(result.action, { type: 'answer', change: { deadline: 'ownPace', minutes: 20 } });
});

Deno.test('an answer out of range is not applied: a clarifying reply, or not understood', async () => {
  const bad = { action: 'answer', deadline: '2028-01-01', minutes: 999 };
  assertEquals((await run(gemini({ ...bad, reply: 'いつごろを考えていますか？' }))).action, { type: 'clarify' });
  assertEquals((await run(gemini(bad))).action, { type: 'unclear' });
});

Deno.test('a hedged value is never applied: the app asks first', async () => {
  const result = await run(gemini({ action: 'answer', minutes: 20, hedged: true }));
  assertEquals(result.action, { type: 'whatIf', change: { minutes: 20 }, clarify: true });
});

Deno.test('a what-if keeps its values and is previewed, not applied', async () => {
  const result = await run(gemini({ action: 'whatIf', deadline: 'ownPace' }), turn({ step: 'plan' }));
  assertEquals(result.action, { type: 'whatIf', change: { deadline: 'ownPace' }, clarify: false });
});

Deno.test('a topic off the list is "other"; asking needs a known question', async () => {
  assertEquals((await run(gemini({ action: 'topic', topic: 'weather' }))).action, { type: 'topic', topic: 'other' });
  assertEquals((await run(gemini({ action: 'ask', askAbout: 'reminders' }))).action, { type: 'ask', slot: 'reminders' });
  assertEquals((await run(gemini({ action: 'ask', askAbout: 'places' }))).action, { type: 'unclear' });
});

Deno.test('a clarifying question needs its words; not understood has none', async () => {
  assertEquals((await run(gemini({ action: 'clarify', reply: '' }))).action, { type: 'unclear' });
  const unclear = await run(gemini({ action: 'unclear', reply: 'お天気の話は苦手です。' }));
  assertEquals(unclear, { version: 5, action: { type: 'unclear' }, reply: null, remember: [], usage: unclear.usage });
});

Deno.test('preferences: only the known ones, each once', async () => {
  const result = await run(gemini({ action: 'recommend', remember: ['delegates', 'delegates', 'likesCats'] }));
  assertEquals(result.remember, ['delegates']);
});

Deno.test('an answer of the wrong shape is ai/failed', async () => {
  const error = await assertRejects(() => run({ action: 'dance' }), ApiError);
  assertEquals(error.code, 'ai/failed');
});

// ---- The reply ------------------------------------------------------------------------------

Deno.test('the reply may point at facts the app sent, never make up its own numbers', () => {
  const i = input();
  assertEquals(checkReply('1日15分なら{{own-15.finish}}ごろです。', i), null); // a number of its own
  assertEquals(checkReply('この時間なら{{own-15.finish}}ごろに全部始められそうです。', i), 'この時間なら{{own-15.finish}}ごろに全部始められそうです。');
  assertEquals(checkReply('{{own-30.finish}}ごろです。', i), null); // a fact that was not sent
  assertEquals(checkReply('{{selection.words}}{{selection.words}}{{selection.words}}{{selection.words}}{{selection.words}}語', i), null);
});

Deno.test('the reply: numbers in words are numbers too (English and Japanese)', () => {
  const en = input({ replyLanguage: 'en' });
  for (const text of ['Try fifteen minutes a day.', 'In two weeks you could be done.', 'About half of them.', 'Give it a month.']) {
    assertEquals(checkReply(text, en), null, text);
  }
  for (const text of ['十五分くらいがいいですよ。', '二週間で終わります。', '半分くらいです。', '９０％覚えられます。', '数分でも大丈夫です。']) {
    assertEquals(checkReply(text, input()), null, text);
  }
  // "A day" is a unit, not an amount.
  assertEquals(checkReply('1日の時間を決めましょう。', input()), '1日の時間を決めましょう。');
  assertEquals(checkReply('Pick a time you can keep every day.', en), 'Pick a time you can keep every day.');
});

Deno.test('the reply: no promises or guarantees about finishing or remembering', () => {
  for (const text of ['これで必ず覚えられます。', '絶対に間に合います。', '忘れないようになります。']) {
    assertEquals(checkReply(text, input()), null, text);
  }
  for (const text of ['I guarantee you will finish.', "You'll never forget them.", 'You will definitely make it.']) {
    assertEquals(checkReply(text, input({ replyLanguage: 'en' })), null, text);
  }
});

Deno.test('the reply: in the learner\'s language, short, no links', () => {
  assertEquals(checkReply('Let us start small.', input()), null); // Japanese expected
  assertEquals(checkReply('少しずつ始めましょう。', input({ replyLanguage: 'en' })), null);
  assertEquals(checkReply('あ'.repeat(301), input()), null);
  assertEquals(checkReply('詳しくは https://example.com へ', input()), null);
});

Deno.test('a reply that breaks the rules is dropped; the checked action still comes back', async () => {
  const result = await run(gemini({ action: 'offer', options: ['own-10'], recommended: 'own-10', reply: '1日10分なら必ず終わります。' }));
  assertEquals(result.reply, null);
  assertEquals(result.action, { type: 'offer', options: ['own-10'], recommended: 'own-10', complete: false });
  assert(result.version === 5);
});
