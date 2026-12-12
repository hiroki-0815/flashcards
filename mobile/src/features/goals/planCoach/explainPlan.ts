// The coach's words for a typed turn (M4.4, explain-plan v1; spec: docs/api/explain-plan.md).
// Builds the request from what the conversation needs voiced (voiceRequest) and checks the
// answer again: a reaction holds no number at all; anything else, and any failure (offline,
// slow, refused, rate-limited), gives null, and the app's own lines stay.
import { callFunction, type FunctionCaller } from '@/features/account/callFunction';
import { isAppError } from '@/lib/errors';

import { folderRedactor } from './interpretMessage';
import type { Understood, VoiceRequest } from './planConversation';

/** How long the coach waits for its words before using its templates. */
export const EXPLAIN_TIMEOUT_MS = 8_000;
const MAX_TEXT = 240;
const MAX_HISTORY = 6;

export type ExplainInput = {
  replyLanguage: 'ja' | 'en';
  voice: VoiceRequest;
  /** Recent turns, oldest first, as the learner saw them (folder names still in). */
  history: { from: 'coach' | 'learner'; text: string }[];
  /** The lines the AI's words replace, as text. */
  replaces: string[];
  /** The lines that follow, as text. */
  following: string[];
  folderNames: readonly string[];
};

/** A move as the server reads it: what it was, never its values. */
function moveOf(m: Understood) {
  switch (m.kind) {
    case 'set':
    case 'clear':
      return { type: m.kind, slot: m.slot };
    case 'takeRecommendation':
      return { type: 'delegate', slot: m.slot };
    case 'delegate':
      return { type: 'delegate', ...(m.slots === 'open' ? {} : { slot: m.slots[0] }) };
    case 'preference':
      return { type: 'preference', preference: m.preference };
    case 'dissatisfied':
      return { type: 'dissatisfied', about: m.about };
    case 'acceptPlan':
      return { type: 'confirm' };
    case 'places':
      return null;
    default:
      return { type: m.kind };
  }
}

export function explainRequest(input: ExplainInput) {
  const redact = folderRedactor(input.folderNames);
  const { voice } = input;
  const understood = voice.understood.flatMap((m) => {
    const move = moveOf(m);
    return move ? [move] : [];
  });
  return {
    version: 1,
    replyLanguage: input.replyLanguage,
    text: redact(voice.text).slice(0, 500),
    history: input.history
      .slice(-MAX_HISTORY)
      .map((h) => ({ from: h.from, text: redact(h.text).slice(0, 600) })),
    understood: understood.slice(0, 6),
    preferences: voice.preferences,
    plan: voice.plan,
    replaces: input.replaces.slice(0, 8).map((l) => redact(l).slice(0, 400)),
    following: input.following.slice(0, 12).map((l) => redact(l).slice(0, 400)),
    next: voice.next,
  };
}

/** The server's answer, checked; null when there is nothing usable. */
export function checkedExplanation(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const { version, text } = answer as { version?: unknown; text?: unknown };
  if (version !== 1 || typeof text !== 'string') return null;
  const words = text.trim();
  if (!words || words.length > MAX_TEXT) return null;
  // The reaction holds no number and no reference (the app's lines carry every value).
  return /[{}0-9０-９]/.test(words) ? null : words;
}

/** Asks for the coach's words; null on any failure (the templates are used). */
export async function explainPlan(
  client: FunctionCaller | null,
  input: ExplainInput,
): Promise<string | null> {
  let answer: unknown;
  try {
    answer = await callFunction<unknown>(client, 'explain-plan', explainRequest(input), {
      timeoutMs: EXPLAIN_TIMEOUT_MS,
    });
  } catch (e) {
    if (!isAppError(e)) throw e;
    return null;
  }
  return checkedExplanation(answer);
}
