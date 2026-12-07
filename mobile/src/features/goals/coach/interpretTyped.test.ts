// Study Coach C4: typed answers. Requirements (approved): simple answers are read on the phone
// with no AI call; only other text goes to interpret-goal; folders are tap-only and their names
// never leave the phone; offline or AI trouble is reported (taps keep working), never thrown.
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { FunctionCaller } from '@/features/account/callFunction';

import { askingFor, mentionsFolders, READ_TIMEOUT_MS, readTyped } from './interpretTyped';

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

beforeEach(() => {
  calls.length = 0;
  respond = async () => ({ data: { change: {}, understood: false }, error: null });
});

const PLACES = ['未整理', 'Travel', 'Travel / 駅前', '駅'];
const read = (asking: Parameters<typeof readTyped>[1]['asking'], text: string, answers = {}) =>
  readTyped(client, {
    language: 'ja',
    today: TODAY,
    asking,
    answers: { finalCheck: false, ...answers },
    text,
    placeNames: PLACES,
  });

test('a simple answer to the open question is read on the phone: no AI call', async () => {
  expect(await read('deadline', '12月20日')).toEqual({ change: { deadline: '2026-12-20' } });
  expect(await read('minutes', '１５分')).toEqual({ change: { minutes: 15 } });
  expect(await read('reminders', '7時半と21時')).toEqual({
    change: { reminderTimes: ['07:30', '21:00'] },
  });
  expect(calls).toHaveLength(0);
});

test('other text goes to the AI with the answers so far, but never the folders', async () => {
  respond = async () => ({
    data: { change: { deadline: '2026-12-11' }, understood: true },
    error: null,
  });
  const result = await read('deadline', '  来週の金曜まで ', {
    placeIds: ['secret-folder-id'],
    minutes: null,
    reminderTimes: [],
  });
  expect(result).toEqual({ change: { deadline: '2026-12-11' } });
  expect(calls).toEqual([
    {
      name: 'interpret-goal',
      body: {
        language: 'ja',
        today: TODAY,
        asking: 'deadline',
        known: { minutes: null, reminderTimes: [] },
        text: '来週の金曜まで',
      },
    },
  ]);
});

test('with the plan on screen, every typed change goes to the AI (no question to read it by)', async () => {
  await read('plan', '15');
  expect(calls[0].body.asking).toBe('plan');
});

test('folders in an answer are dropped, whatever the server says', async () => {
  respond = async () => ({
    data: { change: { placeIds: ['library'], minutes: 20 }, understood: true },
    error: null,
  });
  expect(await read('plan', '全部、20分')).toEqual({ change: { minutes: 20 } });
  respond = async () => ({
    data: { change: { placeIds: ['library'] }, understood: true },
    error: null,
  });
  expect(await read('plan', '全部')).toEqual({ notRead: 'unclear' });
});

test('not understood, or an empty answer: unclear', async () => {
  expect(await read('plan', 'hmm')).toEqual({ notRead: 'unclear' });
  respond = async () => ({ data: null, error: null });
  expect(await read('plan', 'hmm')).toEqual({ notRead: 'unclear' });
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
    today: TODAY,
    asking: 'plan',
    answers: { finalCheck: false },
    text: '20分',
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
    today: TODAY,
    asking: 'plan',
    answers: { finalCheck: false },
    text: '最初からやり直して',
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
    respond = async () => ({
      data: { change: {}, understood: false, intent: 'question', topic: 'missedDays' },
      error: null,
    });
    expect(await read('plan', '旅行で1週間いないんだけど')).toEqual({ question: 'missedDays' });
    respond = async () => ({
      data: { change: {}, understood: false, intent: 'question', topic: 'weather' },
      error: null,
    });
    expect(await read('plan', 'Tell me a joke')).toEqual({ question: 'other' });
    expect(calls).toHaveLength(2);
  });

  test('a what-if from the AI is previewed, never an answer, even with understood true', async () => {
    respond = async () => ({
      data: { change: { deadline: '2026-12-11' }, understood: true, intent: 'hypothetical' },
      error: null,
    });
    expect(await read('plan', 'What if I finish by next Friday')).toEqual({
      whatIf: { deadline: '2026-12-11' },
      clarify: false,
    });
  });

  test('ambiguous: previewed with a check first', async () => {
    respond = async () => ({
      data: { change: { minutes: 20 }, understood: false, intent: 'ambiguous' },
      error: null,
    });
    expect(await read('plan', 'maybe 20')).toEqual({ whatIf: { minutes: 20 }, clarify: true });
  });

  test('a what-if without values: not understood', async () => {
    respond = async () => ({
      data: { change: {}, understood: false, intent: 'hypothetical' },
      error: null,
    });
    expect(await read('plan', 'what if')).toEqual({ notRead: 'unclear' });
  });

  test('folders never become a what-if, whatever the AI sends', async () => {
    respond = async () => ({
      data: { change: { placeIds: ['x'], minutes: 15 }, understood: false, intent: 'hypothetical' },
      error: null,
    });
    expect(await read('plan', 'what about a quarter hour')).toEqual({
      whatIf: { minutes: 15 },
      clarify: false,
    });
  });

  test('an older server (v3, no intent): an understood text is an answer, as before', async () => {
    respond = async () => ({ data: { change: { minutes: 25 }, understood: true }, error: null });
    expect(await read('minutes', 'about twenty-five')).toEqual({ change: { minutes: 25 } });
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
