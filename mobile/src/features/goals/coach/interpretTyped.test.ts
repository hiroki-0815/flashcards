// Study Coach C4: typed answers. Requirements (approved): simple answers are read on the phone
// with no AI call; only other text goes to interpret-goal; folders are tap-only and their names
// never leave the phone; offline or AI trouble is reported (taps keep working), never thrown.
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { FunctionCaller } from '@/features/account/callFunction';

import {
  askingFor,
  mentionsFolders,
  READ_TIMEOUT_MS,
  readTyped,
  type TurnContext,
} from './interpretTyped';

const TODAY = '2026-12-05';
const calls: { name: string; body: Record<string, unknown> }[] = [];
let respond: () => Promise<{ data: unknown; error: unknown }>;

const client = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
    signInAnonymously: async () => ({ data: { session: null }, error: new Error('unused') }),
  },
  functions: {
    invoke: (name: string, options?: { body?: Record<string, unknown> }) => {
      calls.push({ name, body: options?.body ?? {} });
      return respond();
    },
  },
} as unknown as FunctionCaller;

const httpError = (status: number, code: string) => async () => ({
  data: null,
  error: new FunctionsHttpError(new Response(JSON.stringify({ error: { code } }), { status })),
});

/** The server's v5 turn: an action, words and preferences (nothing unless given). */
const turn =
  (action: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  async () => ({
    data: { version: 5, action, reply: null, remember: [], usage: null, ...extra },
    error: null,
  });

beforeEach(() => {
  calls.length = 0;
  respond = turn({ type: 'unclear' });
});

const PLACES = ['未整理', 'Travel', 'Travel / 駅前', '駅'];
const OPTIONS = [
  { id: 'own-10', deadline: 'ownPace', minutes: 10, finish: '2026-12-20', newToday: 3 },
  { id: 'own-15', deadline: 'ownPace', minutes: 15, finish: '2026-12-14', newToday: 5 },
];
const context = (asking: string): TurnContext => ({
  step: (asking === 'plan' ? 'plan' : asking) as TurnContext['step'],
  draft: { foldersChosen: true },
  facts: [{ id: 'own-10.finish', kind: 'date', value: '2026-12-20' }],
  options: OPTIONS,
  preferences: [],
  history: [],
});
const read = (asking: Parameters<typeof readTyped>[1]['asking'], text: string) =>
  readTyped(client, {
    language: 'ja',
    replyLanguage: 'en',
    today: TODAY,
    asking,
    text,
    placeNames: PLACES,
    context: context(asking),
  });

test('a simple answer to the open question is read on the phone: no AI call', async () => {
  expect(await read('deadline', '12月20日')).toEqual({ change: { deadline: '2026-12-20' } });
  expect(await read('minutes', '１５分')).toEqual({ change: { minutes: 15 } });
  expect(await read('reminders', '7時半と21時')).toEqual({
    change: { reminderTimes: ['07:30', '21:00'] },
  });
  expect(calls).toHaveLength(0);
});

// Changed (v5, 2026-12-07): the AI gets the conversation's context (coachTurn.ts) instead of
// v4's `asking` and `known`; still never folders (see coachTurn.test.ts for the context).
test('other text goes to the AI as a v5 turn with its context, trimmed', async () => {
  respond = turn({ type: 'answer', change: { deadline: '2026-12-11' } });
  const result = await read('deadline', '  来週の金曜まで ');
  expect(result).toEqual({ change: { deadline: '2026-12-11' }, reply: null, remember: [] });
  expect(calls).toEqual([
    {
      name: 'interpret-goal',
      body: {
        version: 5,
        language: 'ja',
        replyLanguage: 'en',
        today: TODAY,
        ...context('deadline'),
        text: '来週の金曜まで',
      },
    },
  ]);
});

test('with the plan on screen, every typed change goes to the AI (no question to read it by)', async () => {
  await read('plan', '15');
  expect(calls[0].body.step).toBe('plan');
});

test('folders in an answer are dropped, whatever the server says', async () => {
  respond = turn({ type: 'answer', change: { placeIds: ['library'], minutes: 20 } });
  expect(await read('plan', '全部、20分')).toEqual({
    change: { minutes: 20 },
    reply: null,
    remember: [],
  });
  respond = turn({ type: 'answer', change: { placeIds: ['library'] } });
  expect(await read('plan', '全部')).toEqual({ notRead: 'unclear' });
});

test('values are checked again: out-of-range days and times, bad reminders are dropped', async () => {
  respond = turn({
    type: 'answer',
    change: { deadline: '2028-01-01', minutes: 500, reminderTimes: ['25:00'] },
  });
  expect(await read('plan', 'whenever')).toEqual({ notRead: 'unclear' });
  respond = turn({ type: 'answer', change: { deadline: 'ownPace', minutes: 15 } });
  expect(await read('deadline', 'のんびりやりたい')).toMatchObject({
    change: { deadline: 'ownPace', minutes: 15 },
  });
});

// Changed (v5, 2026-12-07): an empty or unknown answer from the server is "AI trouble" (the
// text comes back to send again), not "not understood": nothing was read.
test('not understood: unclear; an empty or non-v5 answer: busy (send again)', async () => {
  expect(await read('plan', 'hmm')).toEqual({ notRead: 'unclear' });
  respond = async () => ({ data: null, error: null });
  expect(await read('plan', 'hmm')).toEqual({ notRead: 'busy' });
  // An answer without the v5 mark: never applied.
  respond = async () => ({
    data: { action: { type: 'answer', change: { minutes: 25 } } },
    error: null,
  });
  expect(await read('plan', 'hmm')).toEqual({ notRead: 'busy' });
  // A server still on v4 answering: never applied.
  respond = async () => ({ data: { change: { minutes: 25 }, understood: true }, error: null });
  expect(await read('plan', 'hmm')).toEqual({ notRead: 'busy' });
});

test('blank text is not sent', async () => {
  expect(await read('plan', '   ')).toEqual({ notRead: 'unclear' });
  expect(calls).toHaveLength(0);
});

test('offline: said as offline; the limit or AI trouble: said as busy; never thrown', async () => {
  respond = async () => {
    throw new TypeError('Network request failed');
  };
  expect(await read('plan', '20分にして')).toEqual({ notRead: 'offline' });
  for (const [status, code] of [
    [429, 'rate/limited'],
    [503, 'ai/unavailable'],
    [502, 'ai/failed'],
    [401, 'auth/required'],
  ] as const) {
    respond = httpError(status, code);
    expect(await read('plan', '20分にして')).toEqual({ notRead: 'busy' });
  }
});

test('no Supabase settings at all: offline', async () => {
  const result = await readTyped(null, {
    language: 'ja',
    replyLanguage: 'en',
    today: TODAY,
    asking: 'plan',
    text: '20分にしよう',
    context: context('plan'),
  });
  expect(result).toEqual({ notRead: 'offline' });
});

test('typing is offered for dates, minutes, times and the plan; not for folders or after saving', () => {
  expect(askingFor({ kind: 'question', slot: 'places' })).toBeNull();
  expect(askingFor({ kind: 'question', slot: 'deadline' })).toBe('deadline');
  expect(askingFor({ kind: 'question', slot: 'reminders' })).toBe('reminders');
  expect(askingFor({ kind: 'plan' })).toBe('plan');
  expect(askingFor({ kind: 'fix', journey: null, minutes: 20, words: 30, severe: false })).toBe(
    'plan',
  );
  expect(askingFor({ kind: 'start' })).toBeNull();
  expect(askingFor({ kind: 'addCards' })).toBeNull();
  expect(askingFor(null)).toBeNull();
});

test('text naming a folder gets a pointer to tapping, and is not sent to the AI', async () => {
  expect(await read('plan', '駅前のカードだけにして')).toEqual({ notRead: 'folders' });
  expect(await read('plan', 'travelも入れて')).toEqual({ notRead: 'folders' }); // case
  expect(await read('plan', 'ＴＲＡＶＥＬにして')).toEqual({ notRead: 'folders' }); // full width
  expect(await read('minutes', '未整理を毎日やる')).toEqual({ notRead: 'folders' });
  expect(calls).toHaveLength(0);
});

test('saying "folder" (in either language) gets the pointer too', async () => {
  for (const text of ['別のフォルダにしたい', 'change the folder', 'Inbox only', '受信箱だけ']) {
    expect(await read('plan', text)).toEqual({ notRead: 'folders' });
  }
  expect(calls).toHaveLength(0);
});

test('a one-letter folder name (駅) is not enough: such text still goes to the AI', async () => {
  await read('plan', '駅で毎日15分にして');
  expect(calls).toHaveLength(1);
});

test('folder names are matched by each part of a path, and "All cards" is not a folder', () => {
  expect(mentionsFolders('駅前だけ', ['Travel / 駅前'])).toBe(true);
  expect(mentionsFolders('毎日20分', ['Travel / 駅前'])).toBe(false);
  expect(mentionsFolders('全部で20分', [])).toBe(false);
});

test('no answer within 15 s: said as a timeout (the text can be sent again), never thrown', async () => {
  jest.useFakeTimers();
  try {
    respond = () => new Promise(() => {});
    const result = read('plan', '20分にして');
    await jest.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    expect(await result).toEqual({ notRead: 'timeout' });
  } finally {
    jest.useRealTimers();
  }
});

test('"go back" and "start over" are read on the phone, at any step, even offline: no AI call', async () => {
  expect(await read('minutes', '戻って')).toEqual({ command: 'back' });
  expect(await read('plan', 'start over')).toEqual({ command: 'restart' });
  respond = async () => {
    throw new TypeError('Network request failed');
  };
  expect(await read('deadline', 'go back please')).toEqual({ command: 'back' });
  expect(calls).toHaveLength(0);
  const noClient = await readTyped(null, {
    language: 'ja',
    replyLanguage: 'en',
    today: TODAY,
    asking: 'plan',
    text: '最初からやり直して',
    context: context('plan'),
  });
  expect(noClient).toEqual({ command: 'restart' });
});

describe('questions and what-ifs (C11)', () => {
  test('common questions and what-ifs are read on the phone: no AI call, offline too', async () => {
    respond = async () => {
      throw new Error('offline');
    };
    expect(await read('minutes', 'Is 10 minutes enough?')).toEqual({
      whatIf: { minutes: 10 },
      clarify: false,
    });
    expect(await read('plan', 'FSRSって何？')).toEqual({ question: 'fsrs' });
    expect(calls).toHaveLength(0);
  });

  test('a question from the AI: its topic; one off the list is "other"', async () => {
    respond = turn({ type: 'topic', topic: 'missedDays' });
    expect(await read('plan', '旅行で1週間いないんだけど')).toMatchObject({
      question: 'missedDays',
    });
    respond = turn({ type: 'topic', topic: 'weather' });
    expect(await read('plan', 'Tell me a joke')).toMatchObject({ question: 'other' });
    expect(calls).toHaveLength(2);
  });

  test('a what-if from the AI is previewed, never an answer', async () => {
    respond = turn({ type: 'whatIf', change: { deadline: '2026-12-11' }, clarify: false });
    expect(await read('plan', 'What if I finish by next Friday')).toMatchObject({
      whatIf: { deadline: '2026-12-11' },
      clarify: false,
    });
  });

  test('hedged: previewed with a check first', async () => {
    respond = turn({ type: 'whatIf', change: { minutes: 20 }, clarify: true });
    expect(await read('plan', 'maybe 20')).toMatchObject({
      whatIf: { minutes: 20 },
      clarify: true,
    });
  });

  test('a what-if without values: not understood', async () => {
    respond = turn({ type: 'whatIf', change: {} });
    expect(await read('plan', 'what if')).toEqual({ notRead: 'unclear' });
  });

  test('folders never become a what-if, whatever the AI sends', async () => {
    respond = turn({ type: 'whatIf', change: { placeIds: ['x'], minutes: 15 } });
    expect(await read('plan', 'what about a quarter hour')).toMatchObject({
      whatIf: { minutes: 15 },
      clarify: false,
    });
  });

  test('during a what-if, typing answers what it interrupted', () => {
    expect(
      askingFor({
        kind: 'whatIf',
        change: { minutes: 5 },
        resume: { kind: 'question', slot: 'minutes' },
      }),
    ).toBe('minutes');
    expect(askingFor({ kind: 'whatIf', change: { minutes: 5 }, resume: { kind: 'plan' } })).toBe(
      'plan',
    );
  });
});

// v5: the AI chooses the coach's next move; the phone checks it again.
describe('coach turns (v5)', () => {
  test('starter plans: only those the app sent, at most 3, the recommendation among them', async () => {
    respond = turn({
      type: 'offer',
      options: ['own-15', 'own-99', 'own-15', 'own-10'],
      recommended: 'own-99',
      complete: false,
    });
    expect(await read('minutes', 'それもわからない')).toEqual({
      offer: ['own-15', 'own-10'],
      recommended: null,
      complete: false,
      reply: null,
      remember: [],
    });
  });

  test('no plan the app sent: the app recommends instead', async () => {
    respond = turn({ type: 'offer', options: ['own-99'], recommended: 'own-99' });
    expect(await read('minutes', '勝手に考えて')).toMatchObject({ command: 'recommend' });
  });

  test('leaving it all to the coach: a complete plan offered', async () => {
    respond = turn({ type: 'offer', options: ['own-10'], recommended: 'own-10', complete: true });
    expect(await read('deadline', '全部おまかせ')).toMatchObject({
      offer: ['own-10'],
      recommended: 'own-10',
      complete: true,
    });
  });

  test('the words and preferences come along; unknown preferences are dropped', async () => {
    respond = turn(
      { type: 'recommend' },
      {
        reply: '{{own-10.finish}}ごろを目安に、少しずつ進めましょう。',
        remember: ['unsureTime', 'likesCats'],
      },
    );
    expect(await read('minutes', 'うーん')).toEqual({
      command: 'recommend',
      reply: '{{own-10.finish}}ごろを目安に、少しずつ進めましょう。',
      remember: ['unsureTime'],
    });
  });

  test('another question, or a clarifying question (which needs its words)', async () => {
    respond = turn({ type: 'ask', slot: 'reminders' });
    expect(await read('plan', '通知はどうする？')).toMatchObject({ ask: 'reminders' });
    respond = turn({ type: 'ask', slot: 'places' });
    expect(await read('plan', 'フォルダを変えたい')).toEqual({ notRead: 'folders' }); // never sent
    respond = turn({ type: 'ask', slot: 'places' });
    expect(await read('plan', 'ほかのにしたい')).toEqual({ notRead: 'unclear' });
    respond = turn({ type: 'clarify' }, { reply: '平日と週末で変えたいですか？' });
    expect(await read('plan', '日によって違う')).toMatchObject({
      say: true,
      reply: '平日と週末で変えたいですか？',
    });
    respond = turn({ type: 'clarify' });
    expect(await read('plan', '日によって違う')).toEqual({ notRead: 'unclear' });
  });
});
