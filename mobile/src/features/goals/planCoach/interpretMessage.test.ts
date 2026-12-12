// M4.2 (approved 2026-12-11): the v6 request and the answer's second check on the phone.
// Requirements: folder names never leave the phone, in the message or any turn of the history,
// and distinct names get distinct references; the request holds the ledger (values with who
// decided them), never ids; an answer is checked again: unknown or malformed moves and values
// out of range are dropped, and an unusable answer changes nothing ("not understood").
import type { FunctionCaller } from '@/features/account/callFunction';

import { applyMoves, emptyLedger } from './ledger';
import {
  checkedAnswer,
  folderRedactor,
  interpretMessage,
  messageRequest,
  type MessageInput,
} from './interpretMessage';

const TODAY = '2026-12-09';
const FOLDERS = ['Travel / 駅前', '駅・電車', '食べ物', 'Inbox'];

const input = (over: Partial<MessageInput> = {}): MessageInput => ({
  language: 'ja',
  replyLanguage: 'ja',
  today: TODAY,
  open: 'plan',
  ledger: applyMoves(
    emptyLedger(1),
    [
      { kind: 'places', placeIds: ['folder-id-1', 'folder-id-2'] },
      { kind: 'set', slot: 'minutes', value: 15, certainty: 'firm', origin: 'learner' },
      { kind: 'preference', preference: 'prefersShortSessions', origin: 'inferred' },
    ],
    2,
  ),
  shown: [],
  history: [
    { from: 'coach', text: 'どの単語を覚えたいですか？' },
    { from: 'learner', text: '駅・電車, 食べ物' },
    { from: 'coach', text: '駅・電車、食べ物の100語ですね。' },
  ],
  text: '駅前の単語は来週の旅行までに',
  folderNames: FOLDERS,
  ...over,
});

describe('folder names never leave the phone', () => {
  test('each distinct name gets its own reference, in any width or case', () => {
    const redact = folderRedactor(FOLDERS);
    expect(redact('駅・電車と食べ物、それに駅前')).toBe('[folder 3]と[folder 4]、それに[folder 2]');
    expect(redact('the TRAVEL ones and the inbox')).toBe('the [folder 1] ones and the [folder 5]');
    expect(redact('ｉｎｂｏｘ')).toBe('[folder 5]');
  });

  test('a longer name is replaced whole, never left half visible', () => {
    const redact = folderRedactor(['駅', '駅前広場']);
    expect(redact('駅前広場と駅')).toBe('[folder 2]と[folder 1]');
  });

  test('nothing in the request holds a folder name or a folder id', () => {
    const json = JSON.stringify(messageRequest(input()));
    for (const secret of ['駅前', '駅・電車', '食べ物', 'Travel', 'folder-id-1', 'folder-id-2'])
      expect(json).not.toContain(secret);
    expect(json).toContain('[folder 2]');
  });
});

describe('the request', () => {
  test("the ledger's values with who decided them, the open question, the message", () => {
    const request = messageRequest(input());
    expect(request).toMatchObject({
      version: 6,
      open: 'plan',
      ledger: {
        foldersChosen: true,
        minutes: { value: 15, by: 'learner', confirmed: true },
        deadline: { value: null, by: 'default', confirmed: false },
        reminders: { value: null, by: 'default', confirmed: false },
        suggestions: {},
        preferences: [{ kind: 'prefersShortSessions', by: 'inferred' }],
      },
      text: '[folder 2]の単語は来週の旅行までに',
    });
  });

  test('the times on screen are sent with ids, in order', () => {
    const request = messageRequest(
      input({
        shown: [
          { id: 'time-1', minutes: 10 },
          { id: 'time-2', minutes: 5 },
        ],
      }),
    );
    expect(request.shown).toEqual([
      { id: 'time-1', minutes: 10 },
      { id: 'time-2', minutes: 5 },
    ]);
  });

  test('the limit is sent with who decided it, and a suggested limit as a suggestion', () => {
    const ledger = applyMoves(
      input().ledger,
      [
        { kind: 'set', slot: 'limit', value: 30, certainty: 'firm', origin: 'learner' },
        { kind: 'set', slot: 'limit', value: 20, certainty: 'hedged', origin: 'learner' },
      ],
      4,
    );
    const request = messageRequest(input({ ledger }));
    expect(request.ledger.limit).toEqual({ value: 30, by: 'learner', confirmed: true });
    expect(request.ledger.suggestions).toEqual({ limit: 20 });
  });

  test('a waiting suggestion is sent as such; at most 12 turns of history', () => {
    const ledger = applyMoves(
      input().ledger,
      [{ kind: 'set', slot: 'minutes', value: 20, certainty: 'hedged', origin: 'learner' }],
      4,
    );
    const history = Array.from({ length: 20 }, (_, i) => ({
      from: 'learner' as const,
      text: `turn ${i}`,
    }));
    const request = messageRequest(input({ ledger, history }));
    expect(request.ledger.suggestions).toEqual({ minutes: 20 });
    expect(request.history).toHaveLength(12);
    expect(request.history.at(-1)?.text).toBe('turn 19');
  });
});

describe('the answer, checked again on the phone', () => {
  const answer = (moves: unknown[], reply: unknown = null) => ({ version: 6, moves, reply });

  test("known moves pass with their values, in order; a correction keeps only the learner's last word", () => {
    expect(
      checkedAnswer(
        answer(
          [
            { type: 'set', slot: 'minutes', value: 15, certainty: 'firm' },
            { type: 'set', slot: 'minutes', value: 20, certainty: 'firm' },
            { type: 'delegate', slots: 'open' },
            { type: 'preference', preference: 'wantsToFinishSooner', by: 'learner' },
          ],
          'わかりました。',
        ),
        TODAY,
      ),
    ).toEqual({
      moves: [
        { kind: 'set', slot: 'minutes', value: 20, certainty: 'firm', origin: 'learner' },
        { kind: 'delegate', slots: 'open' },
        { kind: 'preference', preference: 'wantsToFinishSooner', origin: 'learner' },
      ],
      reply: 'わかりました。',
    });
  });

  test('a value out of range or of the wrong kind drops its move', () => {
    const result = checkedAnswer(
      answer([
        { type: 'set', slot: 'minutes', value: 500, certainty: 'firm' },
        { type: 'set', slot: 'deadline', value: '2026-01-01', certainty: 'firm' },
        { type: 'set', slot: 'reminders', value: ['25:00'], certainty: 'firm' },
        { type: 'set', slot: 'places', value: ['f1'], certainty: 'firm' },
        { type: 'hypothetical', values: { minutes: 10 } },
      ]),
      TODAY,
    );
    expect(result).toEqual({
      moves: [{ kind: 'hypothetical', values: { minutes: 10 } }],
      reply: null,
    });
  });

  test('an invalid last word on a value: nothing about it changes (the earlier value is not applied)', () => {
    const result = checkedAnswer(
      answer([
        { type: 'set', slot: 'minutes', value: 15, certainty: 'firm' },
        { type: 'set', slot: 'minutes', value: 999, certainty: 'firm' },
        { type: 'set', slot: 'deadline', value: '2027-01-31', certainty: 'firm' },
      ]),
      TODAY,
    );
    expect(result).toEqual({
      moves: [
        {
          kind: 'set',
          slot: 'deadline',
          value: '2027-01-31',
          certainty: 'firm',
          origin: 'learner',
        },
      ],
      reply: null,
    });
  });

  test('a tentative last word: the earlier firm value is dropped, only the suggestion stays', () => {
    const result = checkedAnswer(
      answer([
        { type: 'set', slot: 'minutes', value: 15, certainty: 'firm' },
        { type: 'set', slot: 'minutes', value: 20, certainty: 'hedged' },
      ]),
      TODAY,
    );
    expect(result).toMatchObject({ moves: [{ kind: 'set', value: 20, certainty: 'hedged' }] });
  });

  test('a delegation of two values, then one of them set: the set value, the other still delegated', () => {
    const result = checkedAnswer(
      answer([
        { type: 'delegate', slots: ['minutes', 'deadline'] },
        { type: 'set', slot: 'minutes', value: 20, certainty: 'firm' },
      ]),
      TODAY,
    );
    expect(result).toEqual({
      moves: [
        { kind: 'delegate', slots: ['deadline'] },
        { kind: 'set', slot: 'minutes', value: 20, certainty: 'firm', origin: 'learner' },
      ],
      reply: null,
    });
  });

  // Approved 2026-12-12: a listed option is picked by id; the value is the app's own option.
  test("a pick of a listed option is the learner's value, taken from the app's own option", () => {
    const shown = [
      { id: 'time-1', minutes: 10 },
      { id: 'time-2', minutes: 5 },
    ];
    expect(checkedAnswer(answer([{ type: 'pick', option: 'time-2' }]), TODAY, shown)).toEqual({
      moves: [{ kind: 'set', slot: 'minutes', value: 5, certainty: 'firm', origin: 'learner' }],
      reply: null,
    });
  });

  test('a pick of an option that is not on screen changes nothing', () => {
    expect(
      checkedAnswer(answer([{ type: 'pick', option: 'time-3' }]), TODAY, [
        { id: 'time-1', minutes: 10 },
      ]),
    ).toEqual({ notRead: 'unclear' });
  });

  test('a pick is the last word on the daily time: an earlier time in the message is dropped', () => {
    const result = checkedAnswer(
      answer([
        { type: 'set', slot: 'minutes', value: 20, certainty: 'firm' },
        { type: 'pick', option: 'time-1' },
      ]),
      TODAY,
      [{ id: 'time-1', minutes: 10 }],
    );
    expect(result).toMatchObject({ moves: [{ kind: 'set', value: 10 }] });
    expect('moves' in result && result.moves).toHaveLength(1);
  });

  // M4.3 (2026-12-12): an upper limit, apart from an exact time.
  test('a limit is read as one, in range; it can be cleared but never delegated', () => {
    expect(
      checkedAnswer(
        answer([
          { type: 'set', slot: 'limit', value: 20, certainty: 'firm' },
          { type: 'clear', slot: 'limit' },
        ]),
        TODAY,
      ),
    ).toEqual({ moves: [{ kind: 'clear', slot: 'limit' }], reply: null });
    expect(
      checkedAnswer(answer([{ type: 'set', slot: 'limit', value: 0, certainty: 'firm' }]), TODAY),
    ).toEqual({ notRead: 'unclear' });
    expect(
      checkedAnswer(answer([{ type: 'set', slot: 'limit', value: 20, certainty: 'firm' }]), TODAY),
    ).toEqual({
      moves: [{ kind: 'set', slot: 'limit', value: 20, certainty: 'firm', origin: 'learner' }],
      reply: null,
    });
    expect(checkedAnswer(answer([{ type: 'delegate', slots: ['limit'] }]), TODAY)).toEqual({
      notRead: 'unclear',
    });
  });

  test('anything but "firm" is hedged: a value is never applied on a doubtful answer', () => {
    const result = checkedAnswer(
      answer([{ type: 'set', slot: 'minutes', value: 15, certainty: 'sure' }]),
      TODAY,
    );
    expect(result).toMatchObject({ moves: [{ certainty: 'hedged' }] });
  });

  test('typed text can never change the chosen words: a words change in an answer is dropped', () => {
    const result = checkedAnswer(
      answer([
        { type: 'places', placeIds: ['f9'] },
        { type: 'set', slot: 'places', value: ['f9'], certainty: 'firm' },
        { type: 'changeWords' },
      ]),
      TODAY,
    );
    expect(result).toEqual({ moves: [{ kind: 'changeWords' }], reply: null });
  });

  test('an unusable answer changes nothing: not understood', () => {
    expect(checkedAnswer(null, TODAY)).toEqual({ notRead: 'busy' });
    expect(checkedAnswer({ version: 5, action: { type: 'answer' } }, TODAY)).toEqual({
      notRead: 'busy',
    });
    expect(checkedAnswer(answer([{ type: 'saveGoal' }, 'set']), TODAY)).toEqual({
      notRead: 'unclear',
    });
    expect(checkedAnswer(answer([{ type: 'unclear' }]), TODAY)).toEqual({ notRead: 'unclear' });
  });
});

describe('sending', () => {
  const client = (invoke: () => Promise<{ data: unknown; error: unknown }>): FunctionCaller =>
    ({
      auth: {
        getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
        signInAnonymously: async () => ({ data: { session: null }, error: null }),
      },
      functions: { invoke },
    }) as unknown as FunctionCaller;

  test('no connection: "offline" (the phone may still read a formatted value)', async () => {
    const offline = client(async () => {
      throw new Error('network');
    });
    expect(await interpretMessage(offline, input())).toEqual({ notRead: 'offline' });
  });

  test('the answer is checked before anything is returned', async () => {
    const ok = client(async () => ({
      data: { version: 6, moves: [{ type: 'question', topic: 'missedDays' }], reply: null },
      error: null,
    }));
    expect(await interpretMessage(ok, input())).toEqual({
      moves: [{ kind: 'question', topic: 'missedDays' }],
      reply: null,
    });
  });
});
