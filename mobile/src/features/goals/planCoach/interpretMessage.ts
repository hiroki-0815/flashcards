// M4.2 (approved 2026-12-11): every typed message, when online, goes to the AI (interpret-goal
// v6, docs/api/interpret-goal.md), which returns what the learner did as moves. This file builds
// the request from the conversation's ledger and recent turns, and checks the answer again on
// the phone: unknown or malformed moves are dropped, values out of range are dropped, and an
// answer that isn't usable changes nothing.
//
// Privacy: folder names never leave the phone. Each distinct name (each part of a path,
// "Travel / 駅前") becomes its own local reference ("[folder 1]", "[folder 2]") in the message
// and in every turn of the history, so the AI can tell them apart without seeing them.
import { callFunction, type FunctionCaller } from '@/features/account/callFunction';
import { isAppError } from '@/lib/errors';
import type { LearningLanguage } from '@/lib/languages';

import {
  COACH_TOPICS,
  PREFERENCES,
  type CoachTopic,
  type NotReadReason,
  type Preference,
} from '../coach/coachState';
import { addDays, fromDayKey, type DayKey } from '../goalPlan';
import { MAX_GOAL_DAYS } from '../feasibility';
import { MAX_REMINDER_TIMES } from '../reminders';
import type { Ledger, Slot, Values } from './ledger';
import type { Understood } from './planConversation';

export const MAX_HISTORY = 12;
/** How long the coach waits for the AI before the learner can send the text again. */
export const READ_TIMEOUT_MS = 15_000;

export type Open = 'plan' | 'minutes' | 'deadline' | 'reminders' | 'whatIf' | 'card' | 'other';

// ---- Folder names ---------------------------------------------------------------------------

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * Replaces every folder name in a text with its own reference ("[folder 1]"), matched without
 * width or case. Names of one ASCII character are left (they would match inside any word).
 */
export function folderRedactor(names: readonly string[]): (text: string) => string {
  const parts: string[] = [];
  for (const name of names) {
    for (const part of name.split(' / ')) {
      const p = part.normalize('NFKC').trim();
      if (!p || (p.length < 2 && /^[\x00-\x7F]$/u.test(p))) continue;
      if (!parts.some((q) => q.toLowerCase() === p.toLowerCase())) parts.push(p);
    }
  }
  // Longest first, so "駅前" is never left as "[folder 1]前".
  const order = parts
    .map((part, i) => ({ part, ref: `[folder ${i + 1}]` }))
    .sort((a, b) => b.part.length - a.part.length);
  return (text) =>
    order.reduce(
      (out, { part, ref }) => out.replace(new RegExp(escape(part), 'giu'), ref),
      text.normalize('NFKC'),
    );
}

// ---- The request ----------------------------------------------------------------------------

export type ShownOption = { id: string; minutes: number };

/** The daily times on screen as options the AI can pick by id (the app resolves the value). */
export const shownOptions = (minutes: readonly number[]): ShownOption[] =>
  minutes.slice(0, 8).map((m, i) => ({ id: `time-${i + 1}`, minutes: m }));

export type MessageInput = {
  language: LearningLanguage;
  replyLanguage: 'ja' | 'en';
  today: DayKey;
  open: Open;
  ledger: Ledger;
  /** The daily times listed on screen, in order, with ids the AI picks by ("time-1"). */
  shown: ShownOption[];
  /** The recent turns, oldest first, as the learner saw them (folder names still in). */
  history: { from: 'coach' | 'learner'; text: string }[];
  text: string;
  /** Every folder name the learner has (redacted everywhere). */
  folderNames: readonly string[];
};

/** The v6 request: the ledger's values with who decided them; nothing private. */
export function messageRequest(input: MessageInput) {
  const redact = folderRedactor(input.folderNames);
  const { ledger } = input;
  const decision = <V>(d: { value: V; origin: string; confirmed: boolean }) => ({
    value: d.value,
    by: d.origin,
    confirmed: d.confirmed,
  });
  const suggestions: { minutes?: number | null; deadline?: DayKey | null; limit?: number | null } =
    {};
  if (ledger.suggestions.minutes) suggestions.minutes = ledger.suggestions.minutes.value;
  if (ledger.suggestions.deadline) suggestions.deadline = ledger.suggestions.deadline.value;
  if (ledger.suggestions.limit) suggestions.limit = ledger.suggestions.limit.value;
  return {
    version: 6,
    language: input.language,
    replyLanguage: input.replyLanguage,
    today: input.today,
    open: input.open,
    ledger: {
      foldersChosen: (ledger.places.value?.length ?? 0) > 0,
      minutes: decision(ledger.minutes),
      deadline: decision(ledger.deadline),
      reminders: decision(ledger.reminders),
      limit: decision(ledger.limit),
      suggestions,
      preferences: ledger.preferences.map((p) => ({ kind: p.kind, by: p.origin })),
    },
    shown: input.shown.slice(0, 8),
    history: input.history
      .slice(-MAX_HISTORY)
      .map((h) => ({ from: h.from, text: redact(h.text).slice(0, 600) })),
    text: redact(input.text.trim()).slice(0, 500),
  };
}

// ---- The answer, checked again --------------------------------------------------------------

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/u;
const SLOT_NAMES: readonly Slot[] = ['minutes', 'deadline', 'reminders', 'limit'];

const isMinutes = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 240;
const isDeadline = (v: unknown, today: DayKey): v is DayKey | null =>
  v === null ||
  (typeof v === 'string' &&
    fromDayKey(v) !== null &&
    v >= today &&
    v <= addDays(today, MAX_GOAL_DAYS));
const isTimes = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length <= MAX_REMINDER_TIMES &&
  v.every((t) => typeof t === 'string' && TIME.test(t));

function checkedValues(raw: unknown, today: DayKey): Partial<Values> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { minutes, deadline } = raw as Record<string, unknown>;
  const values: Partial<Values> = {};
  if (minutes !== undefined) {
    if (!isMinutes(minutes)) return null;
    values.minutes = minutes;
  }
  if (deadline !== undefined) {
    if (!isDeadline(deadline, today)) return null;
    values.deadline = deadline;
  }
  return Object.keys(values).length > 0 ? values : null;
}

type Raw = Record<string, unknown>;

/** One move from the server, checked; null if it isn't one the app knows or is malformed. */
function checkedMove(raw: Raw, today: DayKey, shown: readonly ShownOption[]): Understood | null {
  const slot = SLOT_NAMES.find((s) => s === raw.slot);
  switch (raw.type) {
    case 'pick': {
      // The learner's own choice of an option on screen; its value is the app's, not the AI's.
      const option = shown.find((o) => o.id === raw.option);
      return option
        ? {
            kind: 'set',
            slot: 'minutes',
            value: option.minutes,
            certainty: 'firm',
            origin: 'learner',
          }
        : null;
    }
    case 'set': {
      if (!slot) return null;
      const { value } = raw;
      const ok =
        slot === 'minutes' || slot === 'limit'
          ? isMinutes(value)
          : slot === 'deadline'
            ? isDeadline(value, today)
            : isTimes(value);
      if (!ok) return null;
      const certainty = raw.certainty === 'firm' ? 'firm' : 'hedged';
      return { kind: 'set', slot, value, certainty, origin: 'learner' } as Understood;
    }
    case 'clear':
      return slot ? { kind: 'clear', slot } : null;
    case 'delegate':
      if (raw.slots === 'open') return { kind: 'delegate', slots: 'open' };
      if (Array.isArray(raw.slots)) {
        // A limit is the learner's own: never left to the coach.
        const slots = SLOT_NAMES.filter(
          (s) => s !== 'limit' && (raw.slots as unknown[]).includes(s),
        );
        return slots.length > 0 ? { kind: 'delegate', slots } : null;
      }
      return null;
    case 'preference': {
      const preference = PREFERENCES.find((p) => p === raw.preference) as Preference | undefined;
      if (!preference) return null;
      return {
        kind: 'preference',
        preference,
        origin: raw.by === 'learner' ? 'learner' : 'inferred',
      };
    }
    case 'hypothetical': {
      const values = checkedValues(raw.values, today);
      return values ? { kind: 'hypothetical', values } : null;
    }
    case 'compare': {
      const options = Array.isArray(raw.options)
        ? raw.options
            .map((o) => checkedValues(o, today))
            .filter((o): o is Partial<Values> => o !== null)
        : [];
      return options.length >= 2 ? { kind: 'compare', values: options.slice(0, 3) } : null;
    }
    case 'dissatisfied': {
      const about = (['time', 'date', 'plan'] as const).find((a) => a === raw.about) ?? 'plan';
      return { kind: 'dissatisfied', about };
    }
    case 'question': {
      const topic: CoachTopic = COACH_TOPICS.find((t) => t === raw.topic) ?? 'other';
      return { kind: 'question', topic };
    }
    case 'confirm':
    case 'reject':
    case 'changeWords':
    case 'back':
    case 'restart':
    case 'chat':
    case 'unclear':
      return { kind: raw.type } as Understood;
    default:
      return null;
  }
}

/** The slots a raw move decides: set and clear their slot, a delegation its listed slots. */
function decided(raw: Raw): Slot[] {
  if (raw.type === 'pick') return ['minutes'];
  if (raw.type === 'set' || raw.type === 'clear') {
    const slot = SLOT_NAMES.find((s) => s === raw.slot);
    return slot ? [slot] : [];
  }
  if (raw.type === 'delegate' && Array.isArray(raw.slots)) {
    return SLOT_NAMES.filter((s) => (raw.slots as unknown[]).includes(s));
  }
  return [];
}

/**
 * Only the learner's last word on each value, before any check (as on the server): a later set,
 * clear or delegation of a slot replaces earlier ones in the same message, and when that last
 * word turns out invalid nothing about the slot changes: a value the learner already took back
 * is never applied in its place. A delegation keeps the slots no later move decides.
 */
function lastWords(moves: Raw[]): Raw[] {
  const last = new Map<Slot, number>();
  moves.forEach((m, i) => decided(m).forEach((slot) => last.set(slot, i)));
  return moves.flatMap((m, i) => {
    const slots = decided(m);
    if (slots.length === 0) return [m];
    const kept = slots.filter((slot) => last.get(slot) === i);
    if (kept.length === 0) return [];
    return [m.type === 'delegate' ? { ...m, slots: kept } : m];
  });
}

export type MessageResult =
  { moves: Understood[]; reply: string | null } | { notRead: NotReadReason };

/** The server's answer, checked; anything unusable is "not understood" and changes nothing. */
export function checkedAnswer(
  answer: unknown,
  today: DayKey,
  shown: readonly ShownOption[] = [],
): MessageResult {
  if (typeof answer !== 'object' || answer === null) return { notRead: 'busy' };
  const { version, moves, reply } = answer as Raw;
  if (version !== 6 || !Array.isArray(moves)) return { notRead: 'busy' };
  const checked = lastWords(moves.filter((m): m is Raw => typeof m === 'object' && m !== null))
    .map((m) => checkedMove(m, today, shown))
    .filter((m): m is Understood => m !== null)
    .slice(0, 6);
  if (checked.length === 0 || checked.every((m) => m.kind === 'unclear')) {
    return { notRead: 'unclear' };
  }
  const words =
    typeof reply === 'string' && reply.trim() && reply.length <= 300 ? reply.trim() : null;
  return { moves: checked, reply: words };
}

/** Sends the message to the AI and checks its answer. */
export async function interpretMessage(
  client: FunctionCaller | null,
  input: MessageInput,
): Promise<MessageResult> {
  let answer: unknown;
  try {
    answer = await callFunction<unknown>(client, 'interpret-goal', messageRequest(input), {
      timeoutMs: READ_TIMEOUT_MS,
    });
  } catch (e) {
    if (!isAppError(e)) throw e;
    if (e.code === 'server/unreachable') return { notRead: 'offline' };
    return { notRead: e.code === 'server/timeout' ? 'timeout' : 'busy' };
  }
  return checkedAnswer(answer, input.today, input.shown);
}
