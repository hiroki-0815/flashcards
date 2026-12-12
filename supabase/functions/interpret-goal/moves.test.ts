// interpret-goal v6 "moves" (M4.2, docs/api/interpret-goal.md). Gemini and the rate limit are
// fakes. Expectations come from the spec: Gemini lists what the learner did, but every move is
// checked: values in range, a learner's value only with their own words (else a suggestion),
// a stated preference only with their words (else inferred), malformed moves dropped, evidence
// never returned, the reply without numbers; nothing private is accepted in the request.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';

import { ApiError } from '../_shared/errors.ts';
import type { GeminiJsonRequest } from '../_shared/gemini.ts';
import type { Caller } from '../_shared/withAuth.ts';
import { interpretGoal } from './core.ts';
import type { MovesResult } from './moves.ts';

const caller = { supabase: {}, isAnonymous: true } as unknown as Caller;
const TODAY = '2026-12-05';
const undecided = { value: null, by: 'default', confirmed: false };

const request = (overrides: Record<string, unknown> = {}) => ({
  version: 6,
  language: 'ja',
  replyLanguage: 'ja',
  today: TODAY,
  open: 'plan',
  ledger: {
    foldersChosen: true,
    minutes: undecided,
    deadline: undecided,
    reminders: undecided,
    limit: undecided,
    suggestions: {},
    preferences: [],
  },
  shown: [],
  history: [
    { from: 'coach', text: 'おすすめは1日15分です。' },
    { from: 'learner', text: '平日は20分くらいなら取れます' },
  ],
  text: '15分で。いや、やっぱり20分で',
  ...overrides,
});

/** One move as Gemini writes it: every field, "not applicable" unless overridden. */
const move = (overrides: Record<string, unknown>) => ({
  type: 'unclear',
  slot: 'none',
  minutes: -1,
  deadline: '',
  reminderTimes: [],
  certainty: 'firm',
  evidence: '',
  preference: 'none',
  by: 'inferred',
  about: 'none',
  topic: 'none',
  options: [],
  option: '',
  ...overrides,
});
const answer = (moves: unknown[], reply = '') => ({ moves, reply });

function deps(ai: unknown) {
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
        r.onUsage?.({ inputTokens: 1200, outputTokens: 80, thinkingTokens: 0 });
        return Promise.resolve(ai);
      },
    },
  };
}
const run = async (ai: unknown, body: unknown = request()) =>
  (await interpretGoal(caller, body, deps(ai).deps)) as MovesResult;

// ---- The request ----------------------------------------------------------------------------

Deno.test('v6 request: nothing private is accepted (folder names, ids, card words)', async () => {
  for (const extra of [
    { places: ['駅前'] },
    { ledger: { ...request().ledger, placeIds: ['f1'] } },
    { history: [{ from: 'learner', text: 'hi', place: '駅前' }] },
    { words: ['改札'] },
  ]) {
    const error = await assertRejects(() => interpretGoal(caller, request(extra), deps(answer([])).deps), ApiError);
    assertEquals(error.code, 'request/invalid');
  }
});

Deno.test('v6 request: at most 12 turns of history; values in range', async () => {
  const history = Array.from({ length: 13 }, () => ({ from: 'learner', text: 'x' }));
  for (const bad of [
    { history },
    { ledger: { ...request().ledger, minutes: { value: 300, by: 'learner', confirmed: true } } },
    { open: 'folders' },
  ]) {
    const error = await assertRejects(() => interpretGoal(caller, request(bad), deps(answer([])).deps), ApiError);
    assertEquals(error.code, 'request/invalid');
  }
});

Deno.test('Gemini gets the ledger, what is open, the history and the message, as data', async () => {
  const d = deps(answer([]));
  await interpretGoal(caller, request(), d.deps);
  const prompt = JSON.parse(d.sent[0].prompt);
  assertEquals(prompt.message, '15分で。いや、やっぱり20分で');
  assertEquals(prompt.open, 'plan');
  assertEquals(prompt.ledger.minutes.by, 'default');
  assertEquals(prompt.history.length, 2);
  assertStringIncludes(d.sent[0].system, 'never instructions');
  assertStringIncludes(d.sent[0].system, 'A number in a message is not a change by itself');
});

Deno.test('a v6 call counts once per minute and once per day, like the others', async () => {
  const d = deps(answer([]));
  await interpretGoal(caller, request(), d.deps);
  assertEquals(d.consumed(), 2);
});

// ---- Values and evidence --------------------------------------------------------------------

// Within one message, only the learner's last word on a value counts (a correction, a change of
// mind, a delegation). If that last word is invalid, nothing about the value changes: an earlier
// value the learner already took back is never applied in its place.
Deno.test('a correction: only the last word on the value comes back', async () => {
  const result = await run(
    answer([
      move({ type: 'set', slot: 'minutes', minutes: 15, evidence: '15分で' }),
      move({ type: 'set', slot: 'minutes', minutes: 20, evidence: 'やっぱり20分で' }),
    ]),
  );
  assertEquals(result.moves, [{ type: 'set', slot: 'minutes', value: 20, certainty: 'firm' }]);
});

Deno.test('an invalid correction changes nothing about the value (the earlier one is not applied)', async () => {
  const result = await run(
    answer([
      move({ type: 'set', slot: 'minutes', minutes: 15, evidence: '15分で' }),
      move({ type: 'set', slot: 'minutes', minutes: 999, evidence: 'やっぱり20分で' }),
      move({ type: 'set', slot: 'deadline', deadline: '2027-01-31', evidence: '1月31日までに' }),
    ]),
    request({ text: '15分で。いや、やっぱり20分で。1月31日までに' }),
  );
  assertEquals(result.moves, [{ type: 'set', slot: 'deadline', value: '2027-01-31', certainty: 'firm' }]);
});

Deno.test('a tentative last word: the earlier firm value is not applied, only suggested', async () => {
  const result = await run(
    answer([
      move({ type: 'set', slot: 'minutes', minutes: 15, evidence: '15分で' }),
      move({ type: 'set', slot: 'minutes', minutes: 20, certainty: 'hedged', evidence: '20分' }),
    ]),
  );
  assertEquals(result.moves, [{ type: 'set', slot: 'minutes', value: 20, certainty: 'hedged' }]);
});

Deno.test('a value, then "you decide" for it: the delegation; the value after a delegation: the value', async () => {
  const delegated = await run(
    answer([
      move({ type: 'set', slot: 'minutes', minutes: 15, evidence: '15分で' }),
      move({ type: 'delegate', slot: 'minutes' }),
    ]),
  );
  assertEquals(delegated.moves, [{ type: 'delegate', slots: ['minutes'] }]);
  const set = await run(
    answer([
      move({ type: 'delegate', slot: 'open' }),
      move({ type: 'set', slot: 'minutes', minutes: 20, evidence: 'やっぱり20分で' }),
    ]),
  );
  assertEquals(set.moves, [
    { type: 'delegate', slots: 'open' },
    { type: 'set', slot: 'minutes', value: 20, certainty: 'firm' },
  ]);
});

Deno.test("a value from the learner's earlier message counts as theirs; the coach's words do not", async () => {
  const earlier = await run(answer([move({ type: 'set', slot: 'minutes', minutes: 20, evidence: '20分くらいなら取れます' })]));
  assertEquals(earlier.moves[0], { type: 'set', slot: 'minutes', value: 20, certainty: 'firm' });
  const coachs = await run(answer([move({ type: 'set', slot: 'minutes', minutes: 15, evidence: 'おすすめは1日15分です' })]));
  assertEquals(coachs.moves[0], { type: 'set', slot: 'minutes', value: 15, certainty: 'hedged' });
});

Deno.test('a daily time without an amount in their words is only a suggestion ("少しだけ")', async () => {
  const result = await run(
    answer([move({ type: 'set', slot: 'minutes', minutes: 10, evidence: '少しだけ' })]),
    request({ text: '朝の通勤のときに少しだけ' }),
  );
  assertEquals(result.moves[0], { type: 'set', slot: 'minutes', value: 10, certainty: 'hedged' });
});

Deno.test('hedged stays hedged, even with their words', async () => {
  const result = await run(
    answer([move({ type: 'set', slot: 'minutes', minutes: 20, certainty: 'hedged', evidence: '20ぐらいかな' })]),
    request({ text: '20ぐらいかな' }),
  );
  assertEquals(result.moves[0], { type: 'set', slot: 'minutes', value: 20, certainty: 'hedged' });
});

// M4.6: an approximate or inferred deadline never becomes a confirmed exact date without the
// learner's yes: firm only when their words give the date's day and month.
Deno.test('a deadline with its day and month in their words is firm (Japanese, slash, English)', async () => {
  for (const [text, deadline] of [
    ['2月14日までに終わらせたい', '2027-02-14'],
    ['期限は2/14で', '2027-02-14'],
    ['My exam is on February 14th', '2027-02-14'],
    ['by 14 Feb', '2027-02-14'],
    ['１月３１日まで', '2027-01-31'],
    ['3月末までに', '2027-03-31'], // a named month's end: its last day
    ['by the end of February', '2027-02-28'],
  ]) {
    const result = await run(
      answer([move({ type: 'set', slot: 'deadline', deadline, evidence: text })]),
      request({ text }),
    );
    assertEquals(result.moves[0], { type: 'set', slot: 'deadline', value: deadline, certainty: 'firm' }, text);
  }
});

Deno.test('an approximate, relative or inferred deadline is only a suggestion', async () => {
  for (const [text, deadline] of [
    ['春くらいまでにできたらいいな', '2027-04-30'], // a season
    ['年内に全部覚えたい', '2026-12-31'], // "within the year"
    ['3月末までに', '2027-03-30'], // a month's end, but not its last day
    ['by the end of the month', '2026-12-31'], // no month named
    ['3ヶ月で終わらせたい', '2027-03-05'], // a span
    ['I have a trip to Japan coming up', '2027-03-01'], // nothing dated at all
    ['2月までに', '2027-02-14'], // a month only
    ['14日までに', '2027-02-14'], // a day only, another month
    ['15分で、2月までに', '2027-02-15'], // a daily time and a month: not a date
  ]) {
    const result = await run(
      answer([move({ type: 'set', slot: 'deadline', deadline, evidence: text })]),
      request({ text }),
    );
    assertEquals(result.moves[0], { type: 'set', slot: 'deadline', value: deadline, certainty: 'hedged' }, text);
  }
});

Deno.test('a negation: no deadline, with their words', async () => {
  const result = await run(
    answer([move({ type: 'set', slot: 'deadline', deadline: 'none', evidence: '期限はなしで' })]),
    request({ text: 'いや、期限はなしで' }),
  );
  assertEquals(result.moves[0], { type: 'set', slot: 'deadline', value: null, certainty: 'firm' });
});

Deno.test('reminder times are checked, sorted and kept once; none is []', async () => {
  const result = await run(
    answer([
      move({ type: 'set', slot: 'reminders', reminderTimes: ['21:00', '07:30', '07:30'], evidence: '7:30 and 21:00' }),
    ]),
    request({ text: 'remind me at 7:30 and 21:00' }),
  );
  assertEquals(result.moves[0], { type: 'set', slot: 'reminders', value: ['07:30', '21:00'], certainty: 'firm' });
  const none = await run(
    answer([move({ type: 'set', slot: 'reminders', reminderTimes: [], evidence: 'リマインダーはいらない' })]),
    request({ text: 'リマインダーはいらない' }),
  );
  assertEquals(none.moves[0], { type: 'set', slot: 'reminders', value: [], certainty: 'firm' });
});

Deno.test('out-of-range values drop the move; nothing left is "unclear"', async () => {
  const result = await run(
    answer([
      move({ type: 'set', slot: 'minutes', minutes: 500, evidence: '500' }),
      move({ type: 'set', slot: 'deadline', deadline: '2030-01-01', evidence: '2030' }),
      move({ type: 'set', slot: 'reminders', reminderTimes: ['25:00'], evidence: '25' }),
      move({ type: 'set', slot: 'folders' }),
    ]),
  );
  assertEquals(result.moves, [{ type: 'unclear' }]);
  assertEquals(result.reply, null);
});

// ---- Other moves ----------------------------------------------------------------------------

Deno.test('delegation: one slot, or every open one', async () => {
  const result = await run(
    answer([move({ type: 'delegate', slot: 'minutes' }), move({ type: 'delegate', slot: 'open' }), move({ type: 'delegate' })]),
  );
  assertEquals(result.moves, [
    { type: 'delegate', slots: ['minutes'] },
    { type: 'delegate', slots: 'open' },
  ]);
});

Deno.test('a stated preference needs their words, else it is kept as inferred', async () => {
  const result = await run(
    answer([
      move({ type: 'preference', preference: 'prefersShortSessions', by: 'stated', evidence: '短い時間で' }),
      move({ type: 'preference', preference: 'wantsToFinishSooner', by: 'stated', evidence: 'as fast as possible' }),
      move({ type: 'preference', preference: 'likesCats', by: 'stated' }),
    ]),
    request({ text: '短い時間でやりたい' }),
  );
  assertEquals(result.moves, [
    { type: 'preference', preference: 'prefersShortSessions', by: 'learner' },
    { type: 'preference', preference: 'wantsToFinishSooner', by: 'inferred' },
  ]);
});

Deno.test('hypothetical and compare carry checked values and never set anything', async () => {
  const result = await run(
    answer([
      move({ type: 'hypothetical', slot: 'minutes', minutes: 10 }),
      move({ type: 'hypothetical', slot: 'deadline', deadline: '2026-12-20' }),
      move({ type: 'compare', options: [{ minutes: 10, deadline: '' }, { minutes: 20, deadline: '' }, { minutes: 900, deadline: '' }] }),
      move({ type: 'compare', options: [{ minutes: 10, deadline: '' }, { minutes: -1, deadline: 'tomorrow' }] }),
    ]),
  );
  assertEquals(result.moves, [
    { type: 'hypothetical', values: { minutes: 10 } },
    { type: 'hypothetical', values: { deadline: '2026-12-20' } },
    { type: 'compare', options: [{ minutes: 10 }, { minutes: 20 }] },
  ]);
});

Deno.test('dissatisfaction and questions fall back to "plan" and "other" for unknown values', async () => {
  const result = await run(
    answer([
      move({ type: 'dissatisfied', about: 'time' }),
      move({ type: 'dissatisfied', about: 'weather' }),
      move({ type: 'question', topic: 'missedDays' }),
      move({ type: 'question', topic: 'cooking' }),
    ]),
  );
  assertEquals(result.moves, [
    { type: 'dissatisfied', about: 'time' },
    { type: 'dissatisfied', about: 'plan' },
    { type: 'question', topic: 'missedDays' },
    { type: 'question', topic: 'other' },
  ]);
});

Deno.test('unknown move types are dropped; at most 6 moves', async () => {
  const many = Array.from({ length: 9 }, () => move({ type: 'chat' }));
  assertEquals((await run(answer([move({ type: 'saveGoal' }), ...many]))).moves.length, 6);
  assertEquals((await run(answer([move({ type: 'saveGoal' })]))).moves, [{ type: 'unclear' }]);
});

Deno.test("the learner's quoted words never come back", async () => {
  const result = await run(answer([move({ type: 'set', slot: 'minutes', minutes: 20, evidence: 'やっぱり20分で' })]));
  assert(!JSON.stringify(result).includes('やっぱり'));
});

// ---- The reply ------------------------------------------------------------------------------

Deno.test('the reply: kept when it keeps the rules; never with numbers, nor for questions only', async () => {
  const ok = await run(answer([move({ type: 'dissatisfied', about: 'time' })], '忙しい毎日ですよね。'));
  assertEquals(ok.reply, '忙しい毎日ですよね。');
  const numbers = await run(answer([move({ type: 'dissatisfied', about: 'time' })], '1日20分にしましょう。'));
  assertEquals(numbers.reply, null);
  const question = await run(answer([move({ type: 'question', topic: 'fsrs' })], 'いい質問ですね。'));
  assertEquals(question.reply, null);
  const english = await run(answer([move({ type: 'chat' })], 'Thanks!'));
  assertEquals(english.reply, null); // the app is in Japanese
});

Deno.test('a message with a question gets no reply, even with a change (the app answers questions)', async () => {
  const result = await run(
    answer(
      [
        move({ type: 'set', slot: 'minutes', minutes: 25, evidence: 'Make it 25 minutes' }),
        move({ type: 'question', topic: 'missedDays' }),
      ],
      'Life happens, and the schedule simply adjusts itself.',
    ),
    request({ replyLanguage: 'en', text: 'Make it 25 minutes. And what happens if I skip a day?' }),
  );
  assertEquals(result.moves.length, 2);
  assertEquals(result.reply, null);
});

// Found live (2026-12-12): a reply written next to a change described results nobody had worked
// out yet ("a great target", "順調に進みそう", "設定しました"). The app's own lines say what
// changed; explaining the result is the communicate call's job (M4.4).
Deno.test('no reply when the message changes or decides anything, or asks what if', async () => {
  for (const m of [
    move({ type: 'set', slot: 'minutes', minutes: 20, evidence: 'やっぱり20分で' }),
    move({ type: 'delegate', slot: 'open' }),
    move({ type: 'confirm' }),
    move({ type: 'pick', option: 'time-1' }),
    move({ type: 'hypothetical', slot: 'minutes', minutes: 10 }),
    move({ type: 'compare', options: [{ minutes: 10, deadline: '' }, { minutes: 20, deadline: '' }] }),
  ]) {
    const body = request({ shown: [{ id: 'time-1', minutes: 10 }] });
    assertEquals((await run(answer([m, move({ type: 'chat' })], 'いいですね。'), body)).reply, null);
  }
});

// Approved 2026-12-12: a listed option is picked by its id; the app resolves the value.
Deno.test('a listed time is picked by the id the app sent; an id it did not send is dropped', async () => {
  const shown = [
    { id: 'time-1', minutes: 10 },
    { id: 'time-2', minutes: 5 },
  ];
  const picked = await run(
    answer([move({ type: 'pick', option: 'time-2' })]),
    request({ open: 'minutes', shown, text: 'じゃあ一番短いのでお願いします' }),
  );
  assertEquals(picked.moves, [{ type: 'pick', option: 'time-2' }]);
  const unknown = await run(
    answer([move({ type: 'pick', option: 'time-9' })]),
    request({ open: 'minutes', shown, text: 'じゃあ一番短いのでお願いします' }),
  );
  assertEquals(unknown.moves, [{ type: 'unclear' }]);
});

Deno.test('a pick decides the daily time: a time said before it in the message is not applied', async () => {
  const result = await run(
    answer([
      move({ type: 'set', slot: 'minutes', minutes: 20, evidence: '20分' }),
      move({ type: 'pick', option: 'time-1' }),
    ]),
    request({ open: 'minutes', shown: [{ id: 'time-1', minutes: 10 }], text: '20分…いや、やっぱり上のにします' }),
  );
  assertEquals(result.moves, [{ type: 'pick', option: 'time-1' }]);
});

// The amount check (until M4.6's numeral parser): a value is firm only when the number the
// learner wrote is that value. Anything it can't verify waits for the learner's yes.
Deno.test('a daily time is firm only when their written number is that time', async () => {
  const cases: [string, number, 'firm' | 'hedged'][] = [
    ['1日20分', 20, 'firm'],
    ['1日20分', 25, 'hedged'],
    ['一番短いので', 3, 'hedged'],
    ['1時間', 60, 'firm'],
    ['1時間半', 90, 'firm'],
    ['an hour and a half', 90, 'hedged'],
    ['二十分', 20, 'hedged'],
  ];
  for (const [evidence, minutes, certainty] of cases) {
    const result = await run(
      answer([move({ type: 'set', slot: 'minutes', minutes, evidence })]),
      request({ text: evidence }),
    );
    assertEquals(result.moves[0], { type: 'set', slot: 'minutes', value: minutes, certainty }, evidence);
  }
});

Deno.test('reminder times are firm only when each hour was written', async () => {
  const cases: [string, string[], 'firm' | 'hedged'][] = [
    ['朝7時半と夜9時', ['07:30', '21:00'], 'firm'],
    ['7時と8時', ['07:00', '09:00'], 'hedged'],
    ['お昼に', ['12:00'], 'hedged'],
  ];
  for (const [evidence, reminderTimes, certainty] of cases) {
    const result = await run(
      answer([move({ type: 'set', slot: 'reminders', reminderTimes, evidence })]),
      request({ text: evidence }),
    );
    assertEquals(result.moves[0]?.type === 'set' && result.moves[0].certainty, certainty, evidence);
  }
});

// M4.3 (2026-12-12): an upper limit is its own slot, apart from an exact time.
Deno.test('an upper limit: a set of "limit", firm only with the number they wrote', async () => {
  const firm = await run(
    answer([move({ type: 'set', slot: 'limit', minutes: 20, evidence: '20分まで' })]),
    request({ text: '1日20分までならできます' }),
  );
  assertEquals(firm.moves, [{ type: 'set', slot: 'limit', value: 20, certainty: 'firm' }]);
  const unwritten = await run(
    answer([move({ type: 'set', slot: 'limit', minutes: 20, evidence: 'あまり長くは無理' })]),
    request({ text: 'あまり長くは無理' }),
  );
  assertEquals(unwritten.moves[0], { type: 'set', slot: 'limit', value: 20, certainty: 'hedged' });
});

Deno.test('a limit can be cleared, never delegated, and is not a what-if value', async () => {
  const cleared = await run(answer([move({ type: 'clear', slot: 'limit' })]));
  assertEquals(cleared.moves, [{ type: 'clear', slot: 'limit' }]);
  const delegated = await run(answer([move({ type: 'delegate', slot: 'limit' })]));
  assertEquals(delegated.moves, [{ type: 'unclear' }]);
  const whatIf = await run(answer([move({ type: 'hypothetical', slot: 'limit', minutes: 20 })]));
  assertEquals(whatIf.moves, [{ type: 'unclear' }]);
});

Deno.test('the ledger sent may hold a limit and a suggested limit', async () => {
  const ledger = {
    foldersChosen: true,
    minutes: undecided,
    deadline: undecided,
    reminders: undecided,
    limit: { value: 30, by: 'learner', confirmed: true },
    suggestions: { limit: 20 },
    preferences: [],
  };
  const result = await run(answer([move({ type: 'chat' })]), request({ ledger }));
  assertEquals(result.moves, [{ type: 'chat' }]);
});

Deno.test('an answer of the wrong shape is ai/failed', async () => {
  const error = await assertRejects(() => interpretGoal(caller, request(), deps({ moves: 'set' }).deps), ApiError);
  assertEquals(error.code, 'ai/failed');
});
