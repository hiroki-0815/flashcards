// explain-plan v1 (M4.4, 2026-12-12; spec: docs/api/explain-plan.md): the coach's reaction to
// a typed message, before the app's own answer. Gemini writes one sentence showing that the
// coach understood the learner's situation (their circumstances, wishes, worries, changes of
// mind). The decision and its reason, every value and every date stay the app's own lines
// (live evaluation 2026-12-12: when the AI restated reasons it got some wrong, and patterns
// can't check meaning). Every reply is checked here: no number at all, no promise, no question,
// nothing called saved, decided, adjusted or changed, nothing the engine's facts contradict. A
// reply that breaks a rule comes back as null: the app shows its own lines only.
//
// Usage: a learner's turn counts once against their daily allowance (interpret-goal's). These
// calls have their own server-side limits (per minute and per day), set so a learner using
// every turn of their allowance never reaches them.
import { z } from 'npm:zod@4.6.7';

import { ApiError } from '../_shared/errors.ts';
import { GeminiError, type GeminiJsonRequest, type GeminiUsage } from '../_shared/gemini.ts';
import {
  DIGITS,
  EN_NUMBER_WORDS,
  JA_NUMBER,
  LINKS,
  PERCENT,
  PROMISES,
} from '../_shared/replyRules.ts';
import type { Caller } from '../_shared/withAuth.ts';
import type { ConsumeRateLimit } from '../ping/core.ts';

export const MODEL = 'gemini-3.5-flash-lite';
/** Resource limits of their own: not the learner's allowance (interpret-goal counts turns). */
export const LIMITS = {
  perMinute: { bucket: 'explain-plan', maxCalls: 10, windowSeconds: 60 },
  perDay: { bucket: 'explain-plan:day', maxCalls: 40, windowSeconds: 86_400 },
} as const;
export const MAX_TEXT = 240;
const LANGUAGE_NAMES = { ja: 'Japanese', en: 'English' } as const;

const MOVE_TYPES = [
  'set',
  'pick',
  'clear',
  'delegate',
  'preference',
  'confirm',
  'reject',
  'hypothetical',
  'compare',
  'dissatisfied',
  'question',
  'changeWords',
  'back',
  'restart',
  'chat',
  'unclear',
] as const;
const SLOTS = ['minutes', 'deadline', 'reminders', 'limit'] as const;
export const PREFERENCES = [
  'unsureDeadline',
  'unsureTime',
  'delegates',
  'prefersOwnPace',
  'prefersDeadline',
  'prefersShortSessions',
  'wantsToFinishSooner',
  'noReminders',
] as const;
const REASONS = ['time', 'workload', 'recall', 'confidence', 'consolidation'] as const;

// ---- Request --------------------------------------------------------------------------------

export const ExplainRequestSchema = z
  .object({
    version: z.literal(1),
    replyLanguage: z.enum(['ja', 'en']),
    /** The learner's message (folder names already replaced on the phone). */
    text: z.string().trim().min(1).max(500),
    history: z
      .array(z.object({ from: z.enum(['coach', 'learner']), text: z.string().max(600) }).strict())
      .max(6),
    /** What interpret-goal read and the app applied, in order (no values). */
    understood: z
      .array(
        z
          .object({
            type: z.enum(MOVE_TYPES),
            slot: z.enum(SLOTS).optional(),
            preference: z.enum(PREFERENCES).optional(),
            about: z.enum(['time', 'date', 'plan']).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(6),
    preferences: z
      .array(z.object({ kind: z.enum(PREFERENCES), by: z.enum(['learner', 'inferred']) }).strict())
      .max(PREFERENCES.length),
    /** The engine's plan for the decisions in effect, as facts without numbers. */
    plan: z
      .object({
        /** Who chose the daily time: the learner, delegated, or the coach (the engine or its pace). */
        timeBy: z.enum(['learner', 'delegated', 'inferred', 'coach', 'default']),
        recommendation: z.enum(['efficient', 'routine', 'usualLearner']),
        /** Why the coach planned at another time than the engine's (null: it didn't). */
        pace: z.enum(['faster', 'fasterWithinLimit', 'notFasterWithinLimit', 'limit']).nullable(),
        /** Estimates from a typical learner (the learner's record is too short). */
        provisional: z.boolean(),
        /** The engine found a meaningfully faster pace with more time. */
        moreTimeHelps: z.boolean(),
        /** The plan changed with this message. */
        changed: z.boolean(),
        deadline: z
          .object({
            likelihood: z.enum(['likely', 'possible', 'unlikely', 'unknown']),
            reason: z.enum(['time', 'consolidation', 'both']).nullable(),
          })
          .strict()
          .nullable(),
        /** What holds the plan back, most first (the engine's explanation). */
        reasons: z.array(z.enum(REASONS)).max(REASONS.length),
      })
      .strict(),
    /** The app's own lines the reply replaces: only a first reaction or a plain "Got it.". */
    replaces: z.array(z.string().max(400)).max(8),
    /** The app's own lines shown after the reply (not to be repeated). */
    following: z.array(z.string().max(400)).max(12),
    /** What the app asks next (with its own words and buttons). */
    next: z.enum(['proposal', 'whatIf', 'times', 'card', 'other']),
  })
  .strict();
export type ExplainRequest = z.infer<typeof ExplainRequestSchema>;

export type ExplainResult = {
  version: 1;
  text: string | null;
  /**
   * When the words were refused: the rule and the words. Only for an authorized evaluation
   * (`isEvaluator`); never in the app's answers.
   */
  refused?: { rule: RefusedRule; text: string };
  usage: GeminiUsage | null;
};

// ---- Prompt ---------------------------------------------------------------------------------

export const EXPLAIN_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
} as const;

const MEANINGS = [
  'Facts and what they mean:',
  '- recommendation "efficient": the recommended daily time is where more minutes stop paying off much, because memories need days between reviews to settle; "routine": memorizing every word within a year looks hard even with much more time, so the plan starts with a steady routine and adapts as reviews come in; "usualLearner": the learner has few reviews yet, so the plan starts from a typical learner and adapts.',
  '- pace "faster": they said they want to finish sooner, so the plan uses the engine\'s faster pace instead of the recommendation; "fasterWithinLimit": the faster pace is above their daily limit, and within the limit more time still gets most words memorized meaningfully sooner, so the plan uses the limit; "notFasterWithinLimit": the faster pace is above their limit, and within it more time would not make a meaningful difference, so the plan keeps the recommendation; "limit": the recommendation is above their limit, so the plan uses the limit (later dates, their choice to keep).',
  '- timeBy "learner": they chose the daily time themselves; "delegated": they left it to the coach; "coach"/"default": the coach chose it.',
  '- provisional: the dates are estimates from a typical learner, not yet from their own reviews.',
  '- moreTimeHelps: the engine found that more daily time gets most words memorized meaningfully sooner. If false, more time would not help much.',
  '- deadline.likelihood: the engine\'s check of their deadline at this daily time ("unknown": it can\'t be estimated yet); reason "time": more daily time would help; "consolidation": memories need more days, more time a day can\'t fix it; "both".',
  '- reasons: what holds the plan back: "time" (more daily time helps), "workload" (reviews of their other words take part of each day), "recall" (their record shows these words need more repetitions), "confidence" (their record is too short to be sure, so the estimate is cautious), "consolidation" (memories need days between reviews).',
].join('\n');

/**
 * M4.6's evaluation only (never served to the app): the AI also explains the decision, from the
 * reasons the app's own lines give, to see whether a model can do it without misstating them.
 */
const RICH_PART =
  'The app\'s part, right after yours ("following"): the plan, the decision and its reason, the dates, the options and the question. After your reaction, add ONE sentence that explains in plain words why the plan is what it is and how that fits their situation, using ONLY the reasons the lines in "following" give: never add a reason, never change, generalise or reverse one, never say the plan was adjusted or changed, and name no time or number (the lines name them). Do not repeat the lines word for word.';

export function buildExplainPrompt(
  input: ExplainRequest,
  variant: 'rich' | null = null,
): { system: string; prompt: string } {
  const language = LANGUAGE_NAMES[input.replyLanguage];
  const system = [
    'You are the Study Coach of a vocabulary app, talking with a learner about their daily study plan.',
    `Write the FIRST sentence of your answer to their latest message, in ${language}: one short, warm, natural sentence (two at most, at most ${MAX_TEXT} characters) that reacts to THEIR situation.`,
    'Your part: show that you understood what is going on for them, specifically: their circumstances, their wish, their worry, or their change of mind, in your own words and tied to what they actually said. Use ONLY what they said in "message" and "history": never invent a circumstance, a reason or a feeling they did not mention (if they only gave a limit, react to wanting to keep the time down, not to a busy schedule they never described). A sentence that would fit any message ("I understand completely", "makes complete sense", "承知しました", "Got it") is not enough.',
    'Do not repeat any value from their message (a time, a date): the app\'s lines name it.',
    variant === 'rich'
      ? RICH_PART
      : 'The app\'s part, right after yours ("following"): the plan, the decision and its reason (the recommendation, their limit, why an earlier choice was replaced, the trade-off between daily time and finishing sooner, a deadline\'s verdict), the dates, the options and the question. Do NOT state, explain, justify or reinterpret any of that yourself, do not name the plan or its daily time, and do not repeat what "following" says: your sentence leads into it, so the two read as one answer.',
    'If they are worried or unhappy about the plan (their daily time, its length), acknowledge the worry without defending or justifying the plan: the app offers other choices next.',
    'If "following" already acknowledges what they set ("Up to 20 min a day, then."), do not acknowledge it again.',
    'Never write any number, date, duration, percentage or word count, not even in words ("ten", "半分", "二週間"), and no {{...}}. Never promise results or say what will happen to their memory. Never say anything is set, saved, decided, adjusted or changed. No question (the app asks next). Do not greet, do not thank them, no emoji, no lists.',
    MEANINGS,
    'Answer as JSON: {"text": "..."}.',
  ].join('\n');
  const prompt = JSON.stringify({
    message: input.text,
    history: input.history,
    understood: input.understood,
    preferences: input.preferences,
    plan: input.plan,
    replaces: input.replaces,
    following: input.following,
    next: input.next,
  });
  return { system, prompt };
}

// ---- Checking the reply ---------------------------------------------------------------------

/** Says something is saved, set or settled (nothing is until the learner confirms). */
const SETTLED =
  /\b(saved|confirmed|finali[sz]ed|locked in|all set|set up|is set|has been set|decided)\b|保存|登録|確定|決定|設定|完了しました/iu;
/** Says the plan was changed: the app's lines say what changed, never the AI's. */
const CHANGED =
  /\b(adjust(?:ed|ing)?|chang(?:ed|ing)|switch(?:ed|ing)|updat(?:ed|ing)|lower(?:ed|ing)|rais(?:ed|ing)|reduc(?:ed|ing)|increas(?:ed|ing))\b|調整|変更|切り替え|変えまし|減らしまし|増やしまし/iu;
/** Calls a deadline reachable. */
const REACHABLE =
  /\b(on track|make it|reach(?:es|ed)? (?:it|your|the)|achievable|doable|realistic|in time|works)\b|間に合|達成でき|到達でき|実現でき|現実的/iu;
/** Says more time would make it sooner. */
const MORE_TIME_SOONER =
  /(more|longer|extra) (?:time|minutes)[^.!]{0,60}\b(sooner|faster|quicker|earlier)\b|\b(sooner|faster|quicker|earlier)\b[^.!]{0,60}(more|longer|extra) (?:time|minutes)|(時間を(?:増や|延ば|伸ば|かけ)|もっと時間|長く(?:す|や))[^。]{0,40}(早|速)/iu;
/** Presents estimates as the learner's own record. */
const OWN_RECORD =
  /\byour (?:own )?(?:history|record|reviews|past reviews|results|data)\b|based on (?:you|your)|(?:あなたの|これまでの|今までの)(?:記録|履歴|復習|結果|データ)/iu;
const QUESTION = /[?？]/u;

/** The rule a refused reply broke (for evaluation; the app only uses accepted words). */
export type RefusedRule =
  | 'length'
  | 'reference'
  | 'number'
  | 'promise'
  | 'link'
  | 'question'
  | 'settled'
  | 'changeClaim'
  | 'reachable'
  | 'moreTime'
  | 'ownRecord'
  | 'language';

/** The reply with its references tidied if it keeps every rule, else the first rule broken. */
export function judgeExplanation(
  reply: string,
  input: ExplainRequest,
): { text: string } | { rule: RefusedRule } {
  let text = reply.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > MAX_TEXT) return { rule: 'length' };
  // The reaction names no value at all: the app's lines that follow carry every one.
  if (/[{}]/u.test(text)) return { rule: 'reference' };
  const words = text;
  if (DIGITS.test(words) || EN_NUMBER_WORDS.test(words) || JA_NUMBER.test(words) || PERCENT.test(words)) {
    return { rule: 'number' };
  }
  if (PROMISES.test(words)) return { rule: 'promise' };
  if (LINKS.test(words)) return { rule: 'link' };
  if (QUESTION.test(words)) return { rule: 'question' };
  if (SETTLED.test(words)) return { rule: 'settled' };
  const { plan } = input;
  if (CHANGED.test(words)) return { rule: 'changeClaim' };
  if (plan.deadline && plan.deadline.likelihood !== 'likely' && REACHABLE.test(words)) return { rule: 'reachable' };
  if (!plan.moreTimeHelps && MORE_TIME_SOONER.test(words)) return { rule: 'moreTime' };
  if (plan.provisional && OWN_RECORD.test(words)) return { rule: 'ownRecord' };
  const japanese = /[぀-ヿ一-鿿]/u.test(words);
  if (input.replyLanguage === 'ja' ? !japanese : japanese) return { rule: 'language' };
  return { text };
}

/** The reply if it keeps every rule, else null (the app then uses its templates). */
export function checkExplanation(reply: string, input: ExplainRequest): string | null {
  const judged = judgeExplanation(reply, input);
  return 'text' in judged ? judged.text : null;
}

// ---- The call -------------------------------------------------------------------------------

const AnswerSchema = z.object({ text: z.string() });

export type ExplainPlanDeps = {
  apiKey: string | undefined;
  /** The caller presented the evaluation token: refusals come with their details. */
  diagnostics?: boolean;
  /** Evaluation only: another model, or the variant under evaluation (see _shared/evaluation.ts). */
  model?: string | null;
  variant?: 'rich' | null;
  thinking?: 'minimal' | 'low' | null;
  consume: ConsumeRateLimit;
  generate: (request: GeminiJsonRequest) => Promise<unknown>;
};

export async function explainPlan(caller: Caller, body: unknown, deps: ExplainPlanDeps): Promise<ExplainResult> {
  const parsed = ExplainRequestSchema.safeParse(body);
  if (!parsed.success) throw new ApiError('request/invalid');
  for (const limit of [LIMITS.perMinute, LIMITS.perDay]) {
    if (!(await deps.consume(caller, limit.bucket, limit.maxCalls, limit.windowSeconds))) {
      throw new ApiError('rate/limited');
    }
  }
  if (!deps.apiKey) throw new Error('GEMINI_API_KEY is not set');
  let usage: GeminiUsage | null = null;
  let answer: unknown;
  try {
    answer = await deps.generate({
      apiKey: deps.apiKey,
      model: deps.model ?? MODEL,
      ...(deps.thinking ? { thinkingLevel: deps.thinking } : {}),
      ...buildExplainPrompt(parsed.data, deps.variant ?? null),
      schema: EXPLAIN_SCHEMA,
      timeoutMs: 8_000,
      onUsage: (u) => (usage = u),
    });
  } catch (error) {
    if (error instanceof GeminiError) {
      throw new ApiError(error.kind === 'unavailable' ? 'ai/unavailable' : 'ai/failed');
    }
    throw error;
  }
  const checked = AnswerSchema.safeParse(answer);
  if (!checked.success) throw new ApiError('ai/failed');
  const judged = judgeExplanation(checked.data.text, parsed.data);
  if ('text' in judged) return { version: 1, text: judged.text, usage };
  return deps.diagnostics
    ? { version: 1, text: null, refused: { rule: judged.rule, text: checked.data.text.slice(0, 400) }, usage }
    : { version: 1, text: null, usage };
}

/** The evaluation token's header (live evaluation only; the app never sends it). */
export { EVAL_HEADER, isEvaluator } from '../_shared/evaluation.ts';
