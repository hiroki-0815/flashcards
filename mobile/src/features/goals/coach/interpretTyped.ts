// Study Coach C4: reads a typed answer. Simple answers are read on the phone (coachParse.ts);
// only text it can't read goes to the `interpret-goal` Edge Function
// (docs/api/interpret-goal.md). Folders are never sent: they are picked with buttons, and text
// about folders gets a pointer to them instead of an AI call.
import { callFunction, type FunctionCaller } from '@/features/account/callFunction';
import { isAppError } from '@/lib/errors';
import type { LearningLanguage } from '@/lib/languages';

import { plainQuotes } from '@/lib/text';

import type { DayKey } from '../goalPlan';
import { readLocally } from './coachIntent';
import type { CoachCommand, TypedSlot } from './coachParse';
import { MAX_REMINDER_TIMES } from '../reminders';
import { addDays, fromDayKey } from '../goalPlan';
import { MAX_GOAL_DAYS } from '../feasibility';
import {
  COACH_TOPICS,
  OWN_PACE,
  PREFERENCES,
  type CoachAsk,
  type CoachChange,
  type CoachTopic,
  type NotReadReason,
  type Preference,
} from './coachState';
import type { TurnFact, TurnStep, turnDraft, turnOptions } from './coachTurn';

/** What the server's `asking` says: the open question, or the plan (also its fix options). */
export type Asking = TypedSlot | 'plan';

/** Typing is offered for these: not for folders (tap-only), nor once the plan is saved. */
export function askingFor(ask: CoachAsk | null): Asking | null {
  if (!ask) return null;
  if (ask.kind === 'question') return ask.slot === 'places' ? null : ask.slot;
  if (ask.kind === 'plan' || ask.kind === 'fix') return 'plan';
  // "Change it?" after a what-if, or plans offered: typing goes on with what it interrupted.
  if (ask.kind === 'whatIf' || ask.kind === 'offer') return askingFor(ask.resume);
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
  | { whatIf: CoachChange; clarify: boolean }
  /** v5: starter plans the AI picked among those the app sent (ids), one perhaps recommended. */
  | { offer: string[]; recommended: string | null; complete: boolean }
  /** v5: the AI moves to another question. */
  | { ask: 'deadline' | 'minutes' | 'reminders' }
  /** v5: the AI's words only (it asks the learner something); nothing changes. */
  | { say: true };

/**
 * How long the coach waits for the AI. The server gives Gemini 20 s, but a chat can't hang
 * that long: after this the learner is told, keeps the text, and can send it again.
 */
export const READ_TIMEOUT_MS = 15_000;

/** Words that mean the learner is talking about folders (compared without width or case). */
const FOLDER_WORDS = ['folder', 'フォルダ', 'inbox', '未整理', '受信箱'];
/** Shorter folder names (駅) are too likely to appear in other answers to count. */
const MIN_NAME_LENGTH = 2;

const fold = (text: string) => plainQuotes(text).normalize('NFKC').toLowerCase();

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

/** The server's v5 coach turn (docs/api/interpret-goal.md), checked again here. */
type ServerTurn = {
  version?: number;
  action?: {
    type?: string;
    change?: CoachChange;
    clarify?: boolean;
    options?: unknown;
    recommended?: unknown;
    complete?: unknown;
    topic?: string;
    slot?: string;
  };
  reply?: unknown;
  remember?: unknown;
};

/** What the AI adds (v5): its words (facts still as {{id}}) and preferences to keep. */
export type TurnNotes = { reply: string | null; remember: Preference[] };

const topicOf = (topic: string | undefined): CoachTopic =>
  COACH_TOPICS.find((known) => known === topic) ?? 'other';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Only valid values, never folders (even if a server sent some). */
function cleanChange(change: CoachChange | undefined, today: DayKey): CoachChange {
  const clean: CoachChange = {};
  if (!change) return clean;
  const last = addDays(today, MAX_GOAL_DAYS);
  const { deadline, minutes, reminderTimes } = change;
  if (deadline === OWN_PACE) clean.deadline = OWN_PACE;
  else if (
    typeof deadline === 'string' &&
    fromDayKey(deadline) &&
    deadline >= today &&
    deadline <= last
  ) {
    clean.deadline = deadline;
  }
  if (minutes === null) clean.minutes = null;
  else if (
    typeof minutes === 'number' &&
    Number.isInteger(minutes) &&
    minutes >= 1 &&
    minutes <= 240
  ) {
    clean.minutes = minutes;
  }
  if (
    Array.isArray(reminderTimes) &&
    reminderTimes.length <= MAX_REMINDER_TIMES &&
    reminderTimes.every((t) => typeof t === 'string' && TIME.test(t))
  ) {
    clean.reminderTimes = [...reminderTimes];
  }
  return clean;
}

/** The context of a typed message for the AI (coachTurn.ts): nothing private. */
export type TurnContext = {
  step: TurnStep;
  draft: ReturnType<typeof turnDraft>;
  facts: TurnFact[];
  options: ReturnType<typeof turnOptions>;
  preferences: Preference[];
  history: { from: 'coach' | 'learner'; text: string }[];
};

export async function readTyped(
  client: FunctionCaller | null,
  input: {
    language: LearningLanguage;
    /** The app's display language: the coach's words come in it. */
    replyLanguage: 'ja' | 'en';
    today: DayKey;
    asking: Asking;
    text: string;
    /** The Inbox and folders the learner can pick (not "All cards"). */
    placeNames?: readonly string[];
    context: TurnContext;
  },
): Promise<TypedResult & Partial<TurnNotes>> {
  const text = input.text.trim();
  if (!text) return { notRead: 'unclear' };
  // A command, a question, a what-if or a simple answer that the phone can read: no AI call.
  const local = readLocally(input.asking, text, input.today);
  if (local) return 'whatIf' in local ? { whatIf: local.whatIf, clarify: false } : local;
  if (mentionsFolders(text, input.placeNames ?? [])) return { notRead: 'folders' };
  let turn: ServerTurn | null;
  try {
    turn = await callFunction<ServerTurn>(
      client,
      'interpret-goal',
      {
        version: 5,
        language: input.language,
        replyLanguage: input.replyLanguage,
        today: input.today,
        ...input.context,
        text: text.slice(0, 500),
      },
      { timeoutMs: READ_TIMEOUT_MS },
    );
  } catch (e) {
    if (!isAppError(e)) throw e;
    if (e.code === 'server/unreachable') return { notRead: 'offline' };
    return { notRead: e.code === 'server/timeout' ? 'timeout' : 'busy' };
  }
  const action = turn?.action;
  if (turn?.version !== 5 || !action) return { notRead: 'busy' };
  const reply =
    typeof turn.reply === 'string' && turn.reply.trim() && turn.reply.length <= 300
      ? turn.reply.trim()
      : null;
  const remember = Array.isArray(turn.remember)
    ? PREFERENCES.filter((p) => (turn.remember as unknown[]).includes(p))
    : [];
  const notes = { reply, remember };
  const change = cleanChange(action.change, input.today);
  const hasChange = Object.keys(change).length > 0;
  switch (action.type) {
    case 'answer':
      return hasChange ? { change, ...notes } : { notRead: 'unclear' };
    case 'whatIf':
      return hasChange
        ? { whatIf: change, clarify: action.clarify === true, ...notes }
        : { notRead: 'unclear' };
    case 'offer': {
      // Only plans the app offered; else the app's own recommendation.
      const sent = new Set(input.context.options.map((o) => o.id));
      const ids = Array.isArray(action.options)
        ? [
            ...new Set(
              action.options.filter((id): id is string => typeof id === 'string' && sent.has(id)),
            ),
          ].slice(0, 3)
        : [];
      if (ids.length === 0) return { command: 'recommend', ...notes };
      const recommended =
        typeof action.recommended === 'string' && ids.includes(action.recommended)
          ? action.recommended
          : null;
      return { offer: ids, recommended, complete: action.complete === true, ...notes };
    }
    case 'topic':
      return { question: topicOf(action.topic), ...notes };
    case 'recommend':
    case 'back':
      return { command: action.type, ...notes };
    case 'restart':
      return { command: 'restart', ...notes };
    case 'ask': {
      const slot = (['deadline', 'minutes', 'reminders'] as const).find((s) => s === action.slot);
      return slot ? { ask: slot, ...notes } : { notRead: 'unclear' };
    }
    case 'clarify':
      return reply ? { say: true, ...notes } : { notRead: 'unclear' };
    default:
      return { notRead: 'unclear' };
  }
}
