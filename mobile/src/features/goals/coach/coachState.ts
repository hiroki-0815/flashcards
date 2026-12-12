// The coach's shared vocabulary (kept from C1–C13, pruned in M4.2): the preferences the
// conversation keeps, the topics of questions the app answers with its own templates, and why
// a typed message changed nothing. The conversation itself is planCoach/planConversation.ts.

/**
 * How the learner wants to study, beyond the plan's values: kept for the whole conversation
 * (with who said it: planCoach/ledger.ts) and sent to the AI each turn.
 */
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
export type Preference = (typeof PREFERENCES)[number];

/**
 * What a question is about (C11): answered with a template and the engine's numbers, never
 * by the AI. `other`: not about this plan (said politely).
 */
export type CoachTopic =
  'fsrs' | 'forgotten' | 'established' | 'workload' | 'missedDays' | 'finish' | 'adjust' | 'other';
export const COACH_TOPICS: readonly CoachTopic[] = [
  'fsrs',
  'forgotten',
  'established',
  'workload',
  'missedDays',
  'finish',
  'adjust',
  'other',
];

/**
 * Why a typed message changed nothing: `unclear` (read, but nothing to do), `offline` (no
 * connection, and not a simply formatted value), `timeout` (no answer in time), `busy` (the AI
 * failed or the daily limit is used up), `remindersOff` (times typed, but notifications are
 * off).
 */
export type NotReadReason = 'unclear' | 'offline' | 'busy' | 'timeout' | 'remindersOff';

/** The text never reached the AI (no connection, no answer in time, AI trouble): it can be sent again. */
export const isSendFailure = (reason: NotReadReason) =>
  reason === 'offline' || reason === 'busy' || reason === 'timeout';
