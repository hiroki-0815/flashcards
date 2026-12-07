// Study Coach C4: reads a typed answer. Simple answers are read on the phone (coachParse.ts);
// only text it can't read goes to the `interpret-goal` Edge Function
// (docs/api/interpret-goal.md). Folders are never sent: they are picked with buttons, and text
// about folders gets a pointer to them instead of an AI call.
import { callFunction, type FunctionCaller } from '@/features/account/callFunction';
import { isAppError } from '@/lib/errors';
import type { LearningLanguage } from '@/lib/languages';

import type { DayKey } from '../goalPlan';
import { readLocally } from './coachIntent';
import type { CoachCommand, TypedSlot } from './coachParse';
import {
  COACH_TOPICS,
  type CoachAnswers,
  type CoachAsk,
  type CoachChange,
  type CoachTopic,
  type NotReadReason,
} from './coachState';

/** What the server's `asking` says: the open question, or the plan (also its fix options). */
export type Asking = TypedSlot | 'plan';

/** Typing is offered for these: not for folders (tap-only), nor once the plan is saved. */
export function askingFor(ask: CoachAsk | null): Asking | null {
  if (!ask) return null;
  if (ask.kind === 'question') return ask.slot === 'places' ? null : ask.slot;
  if (ask.kind === 'plan' || ask.kind === 'fix') return 'plan';
  // "Change it?" after a what-if: typing goes on with what it interrupted.
  if (ask.kind === 'whatIf') return askingFor(ask.resume);
  return null;
}

export type TypedResult =
  | { change: CoachChange }
  | { notRead: NotReadReason }
  /** "Go back", "start over" or "what do you recommend?", read on the phone (never sent to the AI). */
  | { command: CoachCommand }
  /** A question about planning or memory: answered by the app, nothing changes. */
  | { question: CoachTopic }
  /**
   * A question with values ("Is 10 minutes enough?"): previewed, never applied without a tap.
   * `clarify`: the AI couldn't tell whether the learner wants the change.
   */
  | { whatIf: CoachChange; clarify: boolean };

/**
 * How long the coach waits for the AI. The server gives Gemini 20 s, but a chat can't hang
 * that long: after this the learner is told, keeps the text, and can send it again.
 */
export const READ_TIMEOUT_MS = 15_000;

/** Words that mean the learner is talking about folders (compared without width or case). */
const FOLDER_WORDS = ['folder', 'フォルダ', 'inbox', '未整理', '受信箱'];
/** Shorter folder names (駅) are too likely to appear in other answers to count. */
const MIN_NAME_LENGTH = 2;

const fold = (text: string) => text.normalize('NFKC').toLowerCase();

/**
 * Whether typed text is about folders: it names one of the learner's places (each part of a
 * path, "Travel / 駅前") or says "folder". Folders are picked by tapping, so such text gets a
 * pointer to the folder answer instead of going to the AI (folder names stay on the phone).
 */
export function mentionsFolders(text: string, placeNames: readonly string[]): boolean {
  const folded = fold(text);
  const names = placeNames
    .flatMap((name) => name.split(' / '))
    .map((name) => fold(name.trim()))
    .filter((name) => name.length >= MIN_NAME_LENGTH);
  return [...FOLDER_WORDS, ...names].some((word) => folded.includes(word));
}

/**
 * v4 adds `intent` (and `topic` for questions). Without it (v3), an understood text is an
 * answer, as before.
 */
type ServerAnswer = {
  change?: CoachChange;
  understood?: boolean;
  intent?: 'answer' | 'hypothetical' | 'ambiguous' | 'question' | 'unclear';
  topic?: string;
};

const topicOf = (topic: string | undefined): CoachTopic =>
  COACH_TOPICS.find((known) => known === topic) ?? 'other';

/** Only the server's own fields, and never folders (even if a server sent some). */
function cleanChange(change: CoachChange | undefined): CoachChange {
  const clean: CoachChange = {};
  if (!change) return clean;
  if (typeof change.deadline === 'string') clean.deadline = change.deadline;
  if (change.minutes === null || typeof change.minutes === 'number') clean.minutes = change.minutes;
  if (Array.isArray(change.reminderTimes)) clean.reminderTimes = change.reminderTimes;
  return clean;
}

export async function readTyped(
  client: FunctionCaller | null,
  input: {
    language: LearningLanguage;
    today: DayKey;
    asking: Asking;
    answers: CoachAnswers;
    text: string;
    /** The Inbox and folders the learner can pick (not "All cards"). */
    placeNames?: readonly string[];
  },
): Promise<TypedResult> {
  const text = input.text.trim();
  if (!text) return { notRead: 'unclear' };
  // A command, a question, a what-if or a simple answer that the phone can read: no AI call.
  const local = readLocally(input.asking, text, input.today);
  if (local) return 'whatIf' in local ? { whatIf: local.whatIf, clarify: false } : local;
  if (mentionsFolders(text, input.placeNames ?? [])) return { notRead: 'folders' };
  const { deadline, minutes, reminderTimes } = input.answers;
  const known = {
    ...(deadline !== undefined ? { deadline } : {}),
    ...(minutes !== undefined ? { minutes } : {}),
    ...(reminderTimes !== undefined ? { reminderTimes } : {}),
  };
  try {
    const answer = await callFunction<ServerAnswer>(
      client,
      'interpret-goal',
      {
        language: input.language,
        today: input.today,
        asking: input.asking,
        known,
        text: text.slice(0, 500),
      },
      { timeoutMs: READ_TIMEOUT_MS },
    );
    const change = cleanChange(answer?.change);
    const hasChange = Object.keys(change).length > 0;
    switch (answer?.intent) {
      case 'question':
        return { question: topicOf(answer.topic) };
      case 'hypothetical':
      case 'ambiguous':
        if (hasChange) return { whatIf: change, clarify: answer.intent === 'ambiguous' };
        return { notRead: 'unclear' };
    }
    return answer?.understood && hasChange ? { change } : { notRead: 'unclear' };
  } catch (e) {
    if (!isAppError(e)) throw e;
    if (e.code === 'server/unreachable') return { notRead: 'offline' };
    return { notRead: e.code === 'server/timeout' ? 'timeout' : 'busy' };
  }
}
