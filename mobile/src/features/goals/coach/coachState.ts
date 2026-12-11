// The coach's shared vocabulary (C1, kept in P6): answers, topics, asks, entries and why typed
// text gave no answer. The words-first coach (planCoach) and the typed-text reading
// (interpretTyped, coachTurn, coachParse) use them; the first coach's state machine is gone.
import type { Target } from '../memorization';
import type { DayKey } from '../goalPlan';

export type CoachSlot = 'places' | 'deadline' | 'minutes' | 'reminders';
/**
 * "At my own pace" (C12), the answer to "by when" without a day: an adaptive goal paced by
 * the daily time (so it needs one), with the engine's estimate of when every word is first
 * studied.
 */
export const OWN_PACE = 'ownPace';
export type OwnPaceAnswer = typeof OWN_PACE;
/** A deadline answer that is a day (not "at my own pace"). */
export const dayOf = (deadline: DayKey | OwnPaceAnswer | undefined): DayKey | undefined =>
  deadline === OWN_PACE ? undefined : deadline;

/** What the learner decided so far; undefined = not answered yet. */
export type CoachAnswers = {
  placeIds?: string[];
  /** A day, or "at my own pace". */
  deadline?: DayKey | OwnPaceAnswer;
  /** null = no daily limit. */
  minutes?: number | null;
  /** [] = no reminders. */
  reminderTimes?: string[];
  /**
   * The learner chose a learning journey (C9): every word (fixed now) in two steps, the
   * deadline being step 1 and `finishOn` the estimated finish. Worked out by the engine, so the
   * plan shown is the plan saved. Dropped when the places, deadline or minutes change.
   */
  journey?: CoachJourney;
  finalCheck: boolean;
  /**
   * The share of the words whose memory the plan aims to establish (90% unless changed on the
   * plan card): a tap, like the final check, not a question.
   */
  coverageTarget?: Target;
};
/**
 * A journey as offered: its words, the estimated day every word is introduced (null: none yet,
 * reviews first), and about how many start by step 1.
 */
export type CoachJourney = { words: string[]; finishOn: DayKey | null; milestoneWords: number };
export type CoachChange = Partial<Omit<CoachAnswers, 'finalCheck' | 'coverageTarget'>>;

/**
 * A starter plan the coach can offer (C12/v5), worked out by the planning engine: at my own
 * pace (or by the engine's suggested day) at a daily time, with the estimate (null: none yet)
 * and today's new words. The AI only picks among them by `id`; choosing one applies `change`.
 */
export type CoachOption = {
  id: string;
  change: CoachChange;
  minutes: number;
  finishOn: DayKey | null;
  newToday: number;
};

/**
 * What the learner said earlier that still matters (v5): kept for the whole conversation and
 * sent to the AI each turn, so it outlives the recent history it sees.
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

// ---- Messages -------------------------------------------------------------------------------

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

/** What the coach's message lets the learner do (only the latest message is active). */
export type CoachAsk =
  /**
   * `recommended`: for minutes, the daily time the plan needs (the coach says why).
   * `suggested`: for the deadline, the day the engine recommends for the minutes (on request),
   * or "at my own pace" when no day within a year fits them.
   */
  | {
      kind: 'question';
      slot: CoachSlot;
      recommended?: number;
      suggested?: DayKey | OwnPaceAnswer;
    }
  /**
   * The goal does not fit: offer what would (either may be null): every word in two steps
   * (recommended), or more minutes a day; or at my own pace (always fits); or keep it anyway.
   * `words`: the goal's words.
   */
  | {
      kind: 'fix';
      journey: CoachJourney | null;
      /** More minutes that fit (never above an hour), or null. */
      minutes: number | null;
      words: number;
      /** More than 1.5× the minutes: "keep anyway" is offered only quietly, worded honestly. */
      severe: boolean;
    }
  | { kind: 'plan' }
  /** After saving: start the first session (or later). */
  | { kind: 'start' }
  /** The library is empty: add cards first. */
  | { kind: 'addCards' }
  /** "Start over?": yes clears the conversation; no goes on with `resume` (what was asked). */
  | { kind: 'restart'; resume: CoachAsk | null }
  /**
   * "What if…?": the change was previewed with the engine; applied only if the learner taps
   * yes, else the conversation goes on with `resume`.
   */
  | { kind: 'whatIf'; change: CoachChange; resume: CoachAsk | null }
  /**
   * Starter plans (the engine's), one perhaps `recommended`: choosing one applies it (nothing
   * is saved); "None of these" goes on with `resume`. `complete`: the learner left it all to
   * the coach, so a choice also answers what is left (no reminders, added later if wanted).
   */
  | {
      kind: 'offer';
      options: CoachOption[];
      recommended: string | null;
      complete: boolean;
      resume: CoachAsk | null;
    };

/**
 * Why typed text gave no answer: `unclear` (nothing usable), `offline` (the AI can't be
 * reached), `busy` (the AI failed or the daily limit is used up), `remindersOff` (times typed,
 * but notifications are off), `folders` (text about folders: they are picked by tapping).
 */
export type NotReadReason = 'unclear' | 'offline' | 'busy' | 'timeout' | 'remindersOff' | 'folders';

/** The text never reached the AI (no connection, no answer in time, AI trouble): it can be sent again. */
export const isSendFailure = (reason: NotReadReason) =>
  reason === 'offline' || reason === 'busy' || reason === 'timeout';
