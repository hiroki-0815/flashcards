// Live evaluation of interpret-goal (M4.3, 2026-12-12): the real app path against the deployed
// Edge Function and its model. Skipped unless LIVE=1: run `pnpm eval:live` in mobile/.
//
// Path per message: messageRequest (folder names redacted) → interpret-goal → checkedAnswer →
// converse('understood'), with a scripted engine (efficient 15 min, a faster pace of 30 min,
// 45 min for a deadline) in place of the forecast, so scenarios check interpretation and the
// coach's decisions, not forecasting. M4.4: a turn worth explaining is put in words by the
// deployed explain-plan, as the app does; the report lists each one for review (naturalness is
// judged by a person).
//
// - Credentials: read from mobile/.env (EXPO_PUBLIC_SUPABASE_URL and _PUBLISHABLE_KEY, both
//   public). One anonymous test user is created on the first run and its token kept outside the
//   repository (LIVE_TOKEN_FILE, default: the OS temp folder), so runs don't add users (the
//   project's sign-up limit stays as it is).
// - The function's own limits apply to the test user: 10 calls a minute (calls are paced to
//   fit; a refused call waits for the next minute and is tried once more) and 30 a day (UTC; a
//   full run needs 31 calls, so split it with LIVE_SINCE=M4.3 or LIVE_ONLY on another day).
// - Output: one JSON line per message to LIVE_OUT (default: the OS temp folder) and a summary
//   in the console. Interpretation mistakes are reported, not failed: the test fails only when
//   the service can't be used (infrastructure), so results stay comparable across models.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { request as httpsRequest } from 'node:https';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FunctionCaller } from '@/features/account/callFunction';
import { createI18n } from '@/lib/i18n/createI18n';

import { addDays, fromDayKey, type DayKey } from '../goalPlan';
import type { MemorizationPlan, Milestones } from '../memorizationPlan';
import {
  checkedAnswer,
  interpretMessage,
  messageRequest,
  shownOptions,
  type MessageInput,
} from './interpretMessage';
import { explainPlan, explainRequest } from './explainPlan';
import { LIVE_FOLDERS, LIVE_SCENARIOS, type LiveOutcome } from './liveScenarios';
import {
  converse,
  currentAsk,
  currentPlan,
  initialState,
  nextWork,
  typingStep,
  voiceRequest,
  type ConversationState,
  type PlanRequest,
} from './planConversation';
import { M46_SCENARIOS } from './liveScenariosM46';
import { lineText, saidText } from './planText';

const live = process.env.LIVE === '1' ? describe : describe.skip;
const OUT = process.env.LIVE_OUT ?? join(tmpdir(), 'interpret-goal-live.jsonl');
const TOKEN_FILE = process.env.LIVE_TOKEN_FILE ?? join(tmpdir(), 'interpret-goal-live-token');
/**
 * M4.6: test users to rotate through when one has used its day's allowance (production limits
 * unchanged): user 0's token in LIVE_TOKEN_FILE, user i's in `<LIVE_TOKEN_FILE>.<i>` (signed up
 * once, then kept). Default 1: one user, as before.
 */
const USERS = Math.max(1, Number(process.env.LIVE_USERS ?? 1));
/**
 * M4.6's model comparison (with the evaluation token only; the server ignores it otherwise):
 * another model for both calls (LIVE_MODEL, e.g. gemini-3.5-flash), and the explanation
 * variant under evaluation (LIVE_VARIANT=rich). Unset: production's.
 */
const MODEL = process.env.LIVE_MODEL ?? null;
const VARIANT = process.env.LIVE_VARIANT ?? null;
/** M4.6: the thinking level for both calls (LIVE_THINKING=minimal); unset: the model's default. */
const THINKING = process.env.LIVE_THINKING ?? null;
const tokenFile = (user: number) => (user === 0 ? TOKEN_FILE : `${TOKEN_FILE}.${user}`);
/**
 * explain-plan's evaluation token (the server's EXPLAIN_EVAL_TOKEN secret), read from a file
 * outside the repository; with it, refused words come with their rule. Without it, refusals are
 * counted but not explained.
 */
const EVAL_TOKEN_FILE =
  process.env.LIVE_EVAL_TOKEN_FILE ?? join(tmpdir(), 'explain-plan-eval-token');
/**
 * Replay: interpret-goal's answers recorded by an earlier run (its LIVE_OUT file) are used
 * again, through the app's own check, and only explain-plan is called live: for comparing
 * explanation changes on the same readings without using the typed-turn allowance.
 */
const REPLAY: Map<string, { raw: unknown; ms: number }> | null = process.env.LIVE_REPLAY
  ? new Map(
      readFileSync(process.env.LIVE_REPLAY, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(
          (line) =>
            JSON.parse(line) as { scenario: string; text: string; raw: unknown; ms: number },
        )
        .map((r) => [`${r.scenario}\u0000${r.text}`, { raw: r.raw, ms: r.ms }]),
    )
  : null;
/** Pause between messages: the function allows 10 calls a minute. */
const PAUSE_MS = Number(process.env.LIVE_PAUSE_MS ?? 6500);
const ONLY = process.env.LIVE_ONLY; // a part of scenario names, to run a few
/** Only the scenarios some milestones added (e.g. "M4.3,M4.4"). */
const SINCE = process.env.LIVE_SINCE?.split(',');

// ---- Talking to the service ------------------------------------------------------------------

function readEnv(): { url: string; key: string } {
  const file = join(__dirname, '../../../../.env');
  const env = Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
  );
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('mobile/.env needs the Supabase URL and publishable key');
  return { url, key };
}

/** A POST with Node's own https (Jest's fetch is Expo's mock). */
function post(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method: 'POST', headers }, (res) => {
      res.setEncoding('utf8'); // whole characters, even when a chunk splits one
      let text = '';
      res.on('data', (chunk: string) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

/** The test user's token: the kept one while it works, else one new sign-up. */
async function token(url: string, key: string, fresh = false, user = 0): Promise<string> {
  const file = tokenFile(user);
  if (!fresh && existsSync(file)) return readFileSync(file, 'utf8').trim();
  const res = await post(
    `${url}/auth/v1/signup`,
    { apikey: key, 'Content-Type': 'application/json' },
    {},
  );
  const accessToken = (JSON.parse(res.text) as { access_token?: string }).access_token;
  if (!accessToken) throw new Error(`test sign-up failed: HTTP ${res.status}`);
  writeFileSync(file, accessToken, { mode: 0o600 });
  return accessToken;
}

type Call = { status: number; ms: number; raw: unknown };

type Auth = { token: string; user: number };

function caller(url: string, key: string, auth: Auth, calls: Call[]): FunctionCaller {
  const evalToken = existsSync(EVAL_TOKEN_FILE) ? readFileSync(EVAL_TOKEN_FILE, 'utf8').trim() : '';
  const send = (name: string, body: unknown) =>
    post(
      `${url}/functions/v1/${name}`,
      {
        apikey: key,
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        ...(evalToken ? { 'x-eval-token': evalToken } : {}),
        ...(evalToken && MODEL ? { 'x-eval-model': MODEL } : {}),
        ...(evalToken && THINKING ? { 'x-eval-thinking': THINKING } : {}),
        ...(evalToken && VARIANT && name === 'explain-plan' ? { 'x-eval-variant': VARIANT } : {}),
      },
      body,
    );
  return {
    auth: {
      getSession: async () => ({ data: { session: { access_token: auth.token } }, error: null }),
      signInAnonymously: async () => ({ data: { session: null, user: null }, error: null }),
    },
    functions: {
      invoke: async (name: string, options?: { body?: unknown }) => {
        const started = Date.now();
        let res = await send(name, options?.body ?? {});
        if (res.status === 401) {
          auth.token = await token(url, key, true, auth.user); // expired: one new user
          res = await send(name, options?.body ?? {});
        }
        while (res.status === 429 && auth.user + 1 < USERS) {
          // Messages are paced under the minute's limit, so a refusal is the day's allowance:
          // the next test user, at once (waiting would outlast the app's own timeout).
          auth.user += 1;
          auth.token = await token(url, key, false, auth.user);
          res = await send(name, options?.body ?? {});
        }
        if (res.status === 429) {
          // No other user: the minute's calls may be used; try once in the next minute.
          await new Promise((r) => setTimeout(r, 61_000 - (Date.now() % 60_000)));
          res = await send(name, options?.body ?? {});
        }
        let raw: unknown = null;
        try {
          raw = JSON.parse(res.text);
        } catch {
          raw = null;
        }
        calls.push({ status: res.status, ms: Date.now() - started, raw });
        if (res.status >= 400) {
          const response = { status: res.status, clone: () => ({ json: async () => raw }) };
          return { data: null, error: new FunctionsHttpError(response) };
        }
        return { data: raw, error: null };
      },
    },
  } as unknown as FunctionCaller; // a fake of the two calls the app makes
}

// ---- A scripted engine -------------------------------------------------------------------------

const TODAY: DayKey = '2026-12-12';
const day = (n: number) => addDays(TODAY, n);
const range = (n: number) => ({ likely: day(n), late: day(n + 7) });
const milestones = (d90: number): Milestones => ({
  firstLearning: range(20),
  held90: range(d90),
  held95: range(d90 + 30),
  all: range(d90 + 120),
});
/** Days to 90% by daily time: 20 min is meaningfully sooner than 15. */
const d90 = (m: number) => Math.round(1800 / m);

function plan(request: PlanRequest): MemorizationPlan {
  const minutes = request.minutes ?? (request.deadline ? 45 : 15);
  const likely = minutes >= 45;
  return {
    target: request.target,
    totalWords: 120,
    earliest: range(30),
    recommendation: 'efficient',
    recommendedMinutes: 15,
    minutes,
    reached: range(d90(minutes) + 120),
    moreTimeHelps: true,
    typical: null,
    reviews: { goalDueToday: 0, otherAnswersToday: 0, otherShareToday: 0 },
    deadline: request.deadline
      ? ({
          estimable: true,
          deadline: request.deadline,
          target: request.target,
          chance: likely ? 0.9 : 0.2,
          reachedChance: likely ? 0.95 : 0.3,
          likelihood: likely ? 'likely' : 'unlikely',
          reason: likely ? null : 'time',
          realistic: { coverage: 0.6, words: 72 },
          firstLearning: range(20),
          alternatives: likely
            ? []
            : [
                { kind: 'moreMinutes', minutesPerDay: 45 },
                { kind: 'laterDay', day: day(200) },
              ],
          beforeEarliest: false,
        } as unknown as MemorizationPlan['deadline']) // only the fields the coach reads
      : null,
    allWords: {
      basis: 'own',
      efficient: { minutes: 15, milestones: milestones(d90(15)) },
      chosen: { minutes, milestones: milestones(d90(minutes)) },
      faster: { minutes: 30, milestones: milestones(d90(30)) },
    },
  };
}

function settle(state: ConversationState): ConversationState {
  let next = state;
  for (let work = nextWork(next); work; work = nextWork(next)) {
    const { request } = work;
    next =
      work.kind === 'plan'
        ? converse(next, {
            type: 'planned',
            request,
            result: { plan: plan(request), confidence: 'personal' },
          })
        : converse(next, {
            type: 'explained',
            request,
            explanation: { limits: ['consolidation'], typical: null, reviewSooner: null },
          });
  }
  return next;
}

const begin = () =>
  settle(
    converse(converse(initialState(TODAY, 90), { type: 'start', cards: 300 }), {
      type: 'places',
      placeIds: ['f2'],
      selection: { name: LIVE_FOLDERS[1], words: 120, notStarted: 120 },
    }),
  );

// ---- The run -----------------------------------------------------------------------------------

type Summary = { name: string; since: string; ok: boolean; expect: string; infra: string[] };
/**
 * M4.4: each turn the coach was asked to put in words. `outcome`: `accepted` (its words shown),
 * `refused` (broke a rule on the server: `rule`), `appRejected` (passed the server, not the
 * app's second check), `failed` (no answer: HTTP error, timeout).
 */
type Voiced = {
  scenario: string;
  message: string;
  outcome: 'accepted' | 'refused' | 'appRejected' | 'failed';
  rule: string | null;
  /** What the model wrote (accepted or refused), references unfilled. */
  words: string | null;
  ms: number;
  status: number | null;
};
type Usage = { inputTokens: number; outputTokens: number; thinkingTokens: number } | null;
const usageOf = (raw: unknown): Usage =>
  ((raw as { usage?: Usage } | null)?.usage ?? null) as Usage;

live('interpret-goal, live', () => {
  jest.setTimeout(30 * 60_000);
  const summary: Summary[] = [];
  const latencies: number[] = [];
  const voicedTurns: Voiced[] = [];
  let messages = 0;
  const { url, key } = process.env.LIVE === '1' ? readEnv() : { url: '', key: '' };
  const auth: Auth = { token: '', user: 0 };

  beforeAll(async () => {
    writeFileSync(OUT, '');
    auth.token = await token(url, key);
  });

  afterAll(() => {
    const sorted = [...latencies].sort((a, b) => a - b);
    const lines = summary.map(
      (s) =>
        `${s.infra.length ? 'INFRA' : s.ok ? 'ok   ' : 'WRONG'} [${s.since}] ${s.name}: ${s.expect}` +
        (s.infra.length ? ` (${s.infra.join(', ')})` : ''),
    );
    const right = summary.filter((s) => s.ok && !s.infra.length).length;
    console.log(
      [
        `interpret-goal live: ${right}/${summary.length} scenarios as required`,
        ...lines,
        `explain-plan: asked ${voicedTurns.length} of ${messages} messages; ` +
          (['accepted', 'refused', 'appRejected', 'failed'] as const)
            .map((o) => `${o} ${voicedTurns.filter((v) => v.outcome === o).length}`)
            .join(', '),
        ...voicedTurns.map(
          (v) =>
            `  ${v.outcome}${v.rule ? ` (${v.rule})` : ''} [${v.scenario}] "${v.message}" → ` +
            `${v.words ?? '-'} (${v.ms} ms)`,
        ),
        `latency ms: median ${sorted[Math.floor(sorted.length / 2)] ?? '-'}, ` +
          `min ${sorted[0] ?? '-'}, max ${sorted.at(-1) ?? '-'}`,
        `details: ${OUT}`,
      ].join('\n'),
    );
  });

  const scenarios = [...LIVE_SCENARIOS, ...M46_SCENARIOS].filter(
    (s) => (!ONLY || s.name.includes(ONLY)) && (!SINCE || SINCE.includes(s.since)),
  );
  for (const scenario of scenarios) {
    test(scenario.name, async () => {
      const i18n = createI18n(scenario.replyLanguage);
      const t = i18n.t.bind(i18n);
      const formatDay = (k: DayKey) =>
        fromDayKey(k)?.toLocaleDateString(scenario.replyLanguage, {
          month: 'short',
          day: 'numeric',
        }) ?? k;
      const placeName = (id: string) =>
        ({ f1: LIVE_FOLDERS[0], f2: LIVE_FOLDERS[1], f3: LIVE_FOLDERS[2] })[id] ?? '';
      const calls: Call[] = [];
      const client = caller(url, key, auth, calls);
      const infra: string[] = [];
      const leaked = new Set<string>();
      let s = begin();
      for (const turn of scenario.turns) {
        if (typeof turn !== 'string') {
          s = settle(converse(s, turn.tap));
          continue;
        }
        const ask = currentAsk(s);
        const input: MessageInput = {
          language: 'ja',
          replyLanguage: scenario.replyLanguage,
          today: TODAY,
          open: typingStep(s) ?? 'other',
          ledger: s.ledger,
          shown: shownOptions(ask?.kind === 'times' ? ask.options.map((o) => o.minutes) : []),
          history: s.entries
            .map((e) => ({
              from: e.from,
              text:
                e.from === 'coach'
                  ? e.lines.map((l) => lineText(l, t, formatDay)).join(' ')
                  : saidText(e.said, t, formatDay, placeName),
            }))
            .filter((h) => h.text !== ''),
          text: turn,
          folderNames: LIVE_FOLDERS,
        };
        const sent = JSON.stringify(messageRequest(input));
        for (const name of ['駅前', '駅・電車', '食べ物', 'Travel']) {
          if (sent.includes(name)) leaked.add(name);
        }
        const turnStarted = Date.now();
        messages += 1;
        const recorded = REPLAY?.get(`${scenario.name}\u0000${turn}`);
        if (REPLAY && !recorded) throw new Error(`nothing recorded for "${turn}"`);
        const result = recorded
          ? checkedAnswer(recorded.raw, TODAY, input.shown)
          : await interpretMessage(client, input);
        if (recorded) calls.push({ status: 200, ms: recorded.ms, raw: recorded.raw });
        const call = calls.at(-1);
        let voiced: Voiced | null = null;
        let explainRaw: unknown = null;
        if (call && call.status < 400) latencies.push(call.ms);
        if ('notRead' in result && result.notRead !== 'unclear') {
          infra.push(`${result.notRead}${call ? ` HTTP ${call.status}` : ''}`);
        }
        if ('moves' in result) {
          s = settle(
            converse(
              s,
              { type: 'understood', text: turn, moves: result.moves },
              { reply: result.reply },
            ),
          );
          // M4.4: the coach's words, when there is something to explain (as the app does).
          const voice = voiceRequest(s);
          if (voice) {
            const request = {
              replyLanguage: scenario.replyLanguage,
              voice,
              history: s.entries
                .filter((e) => e.id < voice.entryId)
                .map((e) => ({
                  from: e.from,
                  text:
                    e.from === 'coach'
                      ? e.lines.map((l) => lineText(l, t, formatDay)).join(' ')
                      : saidText(e.said, t, formatDay, placeName),
                }))
                .filter((h) => h.text !== ''),
              replaces: voice.replaces.map((l) => lineText(l, t, formatDay)),
              following: voice.following.map((l) => lineText(l, t, formatDay)),
              folderNames: LIVE_FOLDERS,
            };
            const sentWords = JSON.stringify(explainRequest(request));
            for (const name of ['駅前', '駅・電車', '食べ物', 'Travel']) {
              if (sentWords.includes(name)) leaked.add(name);
            }
            const started = Date.now();
            const before = calls.length;
            const words = await explainPlan(client, request);
            const explainCall = calls.length > before ? calls[calls.length - 1] : null;
            explainRaw = explainCall?.raw ?? null;
            const answered = explainRaw as {
              text?: string | null;
              refused?: { rule: string; text: string };
            } | null;
            voiced = {
              scenario: scenario.name,
              message: turn,
              outcome: words
                ? 'accepted'
                : answered?.refused
                  ? 'refused'
                  : typeof answered?.text === 'string'
                    ? 'appRejected'
                    : 'failed',
              rule: answered?.refused?.rule ?? null,
              words: answered?.text ?? answered?.refused?.text ?? null,
              ms: Date.now() - started,
              status: explainCall?.status ?? null,
            };
            voicedTurns.push(voiced);
            s = converse(s, { type: 'voiced', entryId: voice.entryId, text: words });
          }
        }
        const lastCoach = [...s.entries].reverse().find((e) => e.from === 'coach');
        appendFileSync(
          OUT,
          JSON.stringify({
            scenario: scenario.name,
            model: MODEL ?? 'production',
            variant: VARIANT,
            thinking: THINKING,
            text: turn,
            open: input.open,
            status: call?.status,
            ms: call?.ms,
            raw: call?.raw,
            result,
            // M4.4: what the evaluation reports for each message.
            interpretUsage: usageOf(call?.raw),
            voiced,
            explainUsage: usageOf(explainRaw),
            // Replayed: the recorded reading's time counts as it did live.
            totalMs: Date.now() - turnStarted + (recorded?.ms ?? 0),
            replayed: !!recorded,
            shown:
              lastCoach?.from === 'coach'
                ? lastCoach.lines.map((l) => lineText(l, t, formatDay)).join(' ')
                : null,
            after: {
              minutes: s.ledger.minutes,
              deadline: s.ledger.deadline,
              limit: s.ledger.limit,
              suggestions: s.ledger.suggestions,
              preferences: s.ledger.preferences,
              planned: currentPlan(s)?.plan.minutes ?? null,
              ask: currentAsk(s)?.kind ?? null,
              coach:
                lastCoach?.from === 'coach'
                  ? lastCoach.lines.map((l) => lineText(l, t, formatDay)).join(' ')
                  : null,
            },
          }) + '\n',
        );
        // Replayed readings use no interpret-goal call; explain-plan's own limit is 10 a minute.
        await new Promise((r) => setTimeout(r, recorded ? (voiced ? 6500 : 0) : PAUSE_MS));
      }
      const outcome: LiveOutcome = {
        ledger: s.ledger,
        planned: currentPlan(s)?.plan.minutes ?? null,
        ask: currentAsk(s)?.kind ?? null,
        leaked: [...leaked],
      };
      summary.push({
        name: scenario.name,
        since: scenario.since,
        ok: scenario.check(outcome),
        expect: scenario.expect,
        infra,
      });
      // A folder name sent is a privacy defect, never just a model mistake.
      expect(outcome.leaked).toEqual([]);
      expect(infra).toEqual([]);
    });
  }
});
