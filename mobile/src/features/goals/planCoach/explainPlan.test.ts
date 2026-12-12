// M4.4 (2026-12-12): the app's side of explain-plan. Requirements: folder names never leave the
// phone; only what was understood is sent, not its values; an answer is used only when every
// value at all (no number, no reference; checked again here, whatever the server did); any
// failure gives null so the app's own lines stay.
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { FunctionCaller } from '@/features/account/callFunction';
import { createI18n } from '@/lib/i18n/createI18n';

import { checkedExplanation, explainPlan, explainRequest, type ExplainInput } from './explainPlan';
import type { VoiceRequest } from './planConversation';
import { lineText } from './planText';

const voice: VoiceRequest = {
  entryId: 7,
  text: '駅・電車の単語は早く終わらせたい、1日20分まで',
  understood: [
    { kind: 'preference', preference: 'wantsToFinishSooner', origin: 'learner' },
    { kind: 'set', slot: 'limit', value: 20, certainty: 'firm', origin: 'learner' },
  ],
  preferences: [{ kind: 'wantsToFinishSooner', by: 'learner' }],
  plan: {
    timeBy: 'coach',
    recommendation: 'efficient',
    pace: 'fasterWithinLimit',
    provisional: false,
    moreTimeHelps: true,
    changed: true,
    deadline: null,
    reasons: [],
  },
  replaces: [{ key: 'noted' }],
  following: [{ key: 'allLeadChosen', params: { minutes: 20, words: 120 } }],
  next: 'proposal',
};
const input = (over: Partial<ExplainInput> = {}): ExplainInput => ({
  replyLanguage: 'ja',
  voice,
  history: [{ from: 'coach', text: '駅・電車の120語ですね。' }],
  replaces: ['わかりました。'],
  following: ['1日20分で、120語すべてを覚えるプランです。'],
  folderNames: ['駅・電車'],
  ...over,
});

describe('the request', () => {
  test('folder names are replaced everywhere; moves go without their values', () => {
    const request = explainRequest(input());
    const sent = JSON.stringify(request);
    expect(sent).not.toContain('駅・電車');
    expect(request.text).toContain('[folder 1]');
    expect(request.understood).toEqual([
      { type: 'preference', preference: 'wantsToFinishSooner' },
      { type: 'set', slot: 'limit' },
    ]);
    expect(request.version).toBe(1);
  });

  test('at most 6 turns of history, the latest', () => {
    const history = Array.from({ length: 9 }, (_, i) => ({
      from: 'learner' as const,
      text: `t${i}`,
    }));
    expect(explainRequest(input({ history })).history.map((h) => h.text)).toEqual([
      't3',
      't4',
      't5',
      't6',
      't7',
      't8',
    ]);
  });
});

describe('checking the answer again', () => {
  const ok = (text: string) => checkedExplanation({ version: 1, text });

  test('a reaction without values: used', () => {
    expect(ok('早く終えたい気持ちと、時間が限られている事情、どちらもよくわかります。')).toBe(
      '早く終えたい気持ちと、時間が限られている事情、どちらもよくわかります。',
    );
  });

  test('a reference, a number of its own, or stray braces: not used', () => {
    expect(ok('{{plan}}なら早まります。')).toBeNull();
    expect(ok('1日25分までにしました。')).toBeNull();
    expect(ok('２０分にしました。')).toBeNull();
    expect(ok('{{plan')).toBeNull();
  });

  test('no text, too long, or another version: not used', () => {
    expect(checkedExplanation({ version: 1, text: null })).toBeNull();
    expect(checkedExplanation({ version: 1, text: '  ' })).toBeNull();
    expect(checkedExplanation({ version: 1, text: 'あ'.repeat(241) })).toBeNull();
    expect(checkedExplanation({ version: 6, text: 'はい。' })).toBeNull();
    expect(checkedExplanation(null)).toBeNull();
  });
});

describe('the call', () => {
  const client = (invoke: () => Promise<unknown>): FunctionCaller =>
    ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
        signInAnonymously: async () => ({ data: { session: null }, error: null }),
      },
      functions: { invoke },
    }) as unknown as FunctionCaller; // a fake of the two calls the app makes

  test('an answer that keeps the rules: its words', async () => {
    const caller = client(async () => ({
      data: { version: 1, text: '上限の中で早く進む時間にしました。', usage: null },
      error: null,
    }));
    await expect(explainPlan(caller, input())).resolves.toBe('上限の中で早く進む時間にしました。');
  });

  test('refused by the server (a reply that broke a rule), rate-limited, offline: null', async () => {
    const refused = client(async () => ({ data: { version: 1, text: null }, error: null }));
    await expect(explainPlan(refused, input())).resolves.toBeNull();
    const limited = client(async () => ({
      data: null,
      error: new FunctionsHttpError({
        status: 429,
        clone: () => ({ json: async () => ({ error: { code: 'rate/limited' } }) }),
      }),
    }));
    await expect(explainPlan(limited, input())).resolves.toBeNull();
    const offline = client(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(explainPlan(offline, input())).resolves.toBeNull();
    await expect(explainPlan(null, input())).resolves.toBeNull();
  });
});

describe("the AI's words on screen", () => {
  test('shown as they came (they hold no value to fill in)', () => {
    const ja = createI18n('ja');
    const line = {
      key: 'aiSaid',
      params: { text: '通勤の電車だけだと、まとまった時間は取りにくいですよね。' },
    };
    expect(lineText(line, ja.t.bind(ja), (d) => d)).toBe(
      '通勤の電車だけだと、まとまった時間は取りにくいですよね。',
    );
  });
});
