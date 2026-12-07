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
    { id: 'own-10.minutes', kind: 'minutes', value: 10 },
    { id: 'own-15.minutes', kind: 'minutes', value: 15 },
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
  // The learner's words Gemini quotes for each value ("" = it chose the value itself).
  deadlineWords: '',
  minutesWords: '',
  remindersWords: '',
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
  const result = await run(
    gemini({ action: 'answer', deadline: 'ownPace', deadlineWords: '自分のペースで', minutes: 20, minutesWords: '1日20分' }),
    turn({ step: 'deadline', text: '自分のペースで、1日20分' }),
  );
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
  assertEquals(checkReply('1日15分なら無理なく続けられそうです。', i), null); // a number of its own
  assertEquals(checkReply('{{own-15.minutes}}なら無理なく続けられそうです。', i), '{{own-15.minutes}}なら無理なく続けられそうです。');
  assertEquals(checkReply('{{own-30.minutes}}がおすすめです。', i), null); // a fact that was not sent
  assertEquals(checkReply('{{own-10.minutes}}{{own-10.minutes}}{{own-10.minutes}}{{own-10.minutes}}{{own-10.minutes}}', i), null);
});

Deno.test('the reply names only daily times: dates and word counts are estimates the app words itself', () => {
  const i = input();
  // Live check: "{{own-20.finish}}に完了できます" stated an estimate as certain.
  assertEquals(checkReply('{{own-15.finish}}に完了できます。', i), null);
  assertEquals(checkReply('{{selection.words}}語を始めましょう。', i), null);
});

Deno.test('the reply: a unit typed after a daily time is left out (shown once, with the value)', () => {
  assertEquals(checkReply('{{own-10.minutes}}分なら続けられそうです。', input()), '{{own-10.minutes}}なら続けられそうです。');
  assertEquals(checkReply('{{own-10.minutes}}間なら大丈夫そうです。', input()), '{{own-10.minutes}}間なら大丈夫そうです。');
  const en = input({ replyLanguage: 'en' });
  assertEquals(checkReply('Try {{own-10.minutes}} minutes a day.', en), 'Try {{own-10.minutes}} a day.');
  assertEquals(checkReply('Try {{own-10.minutes}} a day.', en), 'Try {{own-10.minutes}} a day.');
});

Deno.test('a value Gemini chose for the learner is never applied, only suggested', async () => {
  // Live check: "deadlineはないけど、なるべく早めに終わらせたい" came back with 20 minutes a day.
  const wish = turn({ step: 'deadline', text: 'deadlineはないけど、なるべく早めに終わらせたい' });
  const mixed = await run(
    gemini({ action: 'answer', deadline: 'ownPace', deadlineWords: 'deadlineはないけど', minutes: 20, minutesWords: '' }),
    wish,
  );
  assertEquals(mixed.action, { type: 'answer', change: { deadline: 'ownPace' } });
  // Nothing given: a suggestion the learner confirms ("Change it").
  const tired = turn({ step: 'plan', text: "this feels like too much, I'm tired after work" });
  assertEquals((await run(gemini({ action: 'answer', minutes: 10 }), tired)).action, {
    type: 'whatIf',
    change: { minutes: 10 },
    clarify: true,
  });
});

Deno.test("the words Gemini quotes must be the learner's own", async () => {
  // Words the learner never wrote: not given.
  const made = await run(gemini({ action: 'answer', minutes: 20, minutesWords: '1日20分' }), turn({ text: 'もっと早く' }));
  assertEquals(made.action.type, 'whatIf');
  // Their words, in another width, case or with a smart quote: given.
  const own = await run(
    gemini({ action: 'answer', minutes: 15, minutesWords: "15 MIN, I'D SAY" }),
    turn({ text: '１５ min, I’d say' }),
  );
  assertEquals(own.action, { type: 'answer', change: { minutes: 15 } });
  // Said earlier in the conversation: given.
  const earlier = turn({
    history: [{ from: 'learner', text: '通勤で20分' }, { from: 'coach', text: '期限は？' }],
    text: '年内',
  });
  const both = await run(
    gemini({ action: 'answer', deadline: '2026-12-31', deadlineWords: '年内', minutes: 20, minutesWords: '20分' }),
    earlier,
  );
  assertEquals(both.action, { type: 'answer', change: { deadline: '2026-12-31', minutes: 20 } });
  // The coach's words are not the learner's.
  const coach = turn({ history: [{ from: 'coach', text: '15分がおすすめです' }], text: 'うん' });
  assertEquals((await run(gemini({ action: 'answer', minutes: 15, minutesWords: '15分' }), coach)).action.type, 'whatIf');
});

Deno.test('a daily time or reminder time must be an amount the learner wrote', async () => {
  // Live check: "朝の通勤のときに少しだけ" was quoted for 10 minutes.
  const little = turn({ text: '朝の通勤のときに少しだけ' });
  assertEquals((await run(gemini({ action: 'answer', minutes: 10, minutesWords: '少しだけ' }), little)).action.type, 'whatIf');
  for (const [text, words, minutes] of [
    ['一日ちょうど二十分で', '二十分', 20],
    ['half an hour on weekdays', 'half an hour', 30],
    ['1時間くらいなら毎日', '1時間', 60],
  ] as const) {
    const result = await run(gemini({ action: 'answer', minutes, minutesWords: words }), turn({ text }));
    assertEquals(result.action, { type: 'answer', change: { minutes } }, text);
  }
  // No daily limit is not an amount, but must be their words.
  const noLimit = await run(gemini({ action: 'answer', minutes: 0, minutesWords: '制限なし' }), turn({ text: '時間は制限なしで' }));
  assertEquals(noLimit.action, { type: 'answer', change: { minutes: null } });
  // Reminders: a time they wrote; "no reminders" needs only their words.
  const night = turn({ step: 'reminders', text: '毎晩9時に通知して' });
  const nine = await run(
    gemini({ action: 'answer', remindersMentioned: true, reminderTimes: ['21:00'], remindersWords: '毎晩9時' }),
    night,
  );
  assertEquals(nine.action, { type: 'answer', change: { reminderTimes: ['21:00'] } });
  const morning = turn({ step: 'reminders', text: '朝に通知して' });
  const guessed = await run(
    gemini({ action: 'answer', remindersMentioned: true, reminderTimes: ['07:00'], remindersWords: '朝' }),
    morning,
  );
  assertEquals(guessed.action.type, 'whatIf');
  const none = await run(
    gemini({ action: 'answer', remindersMentioned: true, reminderTimes: [], remindersWords: '通知はいらない' }),
    turn({ step: 'reminders', text: '通知はいらない' }),
  );
  assertEquals(none.action, { type: 'answer', change: { reminderTimes: [] } });
  // A deadline needs their words too: none quoted, a suggestion ("来年の春くらいかな").
  const spring = turn({ step: 'deadline', text: '来年の春くらいかな' });
  assertEquals((await run(gemini({ action: 'answer', deadline: '2027-03-31' }), spring)).action.type, 'whatIf');
  // A deadline needs only their words, no amount ("年内", "next Friday").
  const year = await run(gemini({ action: 'answer', deadline: '2026-12-31', deadlineWords: '年内' }), turn({ text: '年内に' }));
  assertEquals(year.action, { type: 'answer', change: { deadline: '2026-12-31' } });
});

Deno.test('a value the learner gave is applied, also once the plan is shown', async () => {
  for (const step of ['minutes', 'plan', 'fix']) {
    const result = await run(
      gemini({ action: 'answer', minutes: 30, minutesWords: '30分' }),
      turn({ step, text: 'やっぱり30分にして' }),
    );
    assertEquals(result.action, { type: 'answer', change: { minutes: 30 } }, step);
  }
});

Deno.test("the AI's words open the coach's message, except for a topic (the app explains)", async () => {
  const reply = 'いいですね。';
  for (const answer of [
    { action: 'answer', minutes: 10 },
    { action: 'whatIf', minutes: 20 },
    { action: 'offer', options: ['own-10'] },
    { action: 'recommend' },
    { action: 'back' },
    { action: 'restart' },
    { action: 'ask', askAbout: 'reminders' },
    { action: 'clarify' },
  ]) {
    assertEquals((await run(gemini({ ...answer, reply }))).reply, reply, answer.action);
  }
  assertEquals((await run(gemini({ action: 'topic', topic: 'forgotten', reply }))).reply, null);
  assertEquals((await run(gemini({ action: 'unclear', reply }))).reply, null);
});
