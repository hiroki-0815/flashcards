// Study Coach (C1): the conversation's state and rules. Pure. The coach leads: after each answer
// it acknowledges what changed (with the learner's own numbers), then asks the next missing
// thing, or shows the plan. Every coach message is a template key plus numbers from `facts`,
// which the app reads from the planning engine (FSRS, workload forecast, fit check): never
// from the AI. Answers can be changed at any time; only what they affect is recalculated.
import type { Target } from '../memorization';
import type { DayKey } from '../goalPlan';
import { MEMORY_ESTABLISHED } from '@/features/study/memory';

import { isSevere, recommendedMinutes } from '../goalChoices';

export type CoachSlot = 'places' | 'deadline' | 'minutes' | 'reminders';
/** The order the coach asks in; an answered slot is skipped. */
export const SLOT_ORDER: readonly CoachSlot[] = ['places', 'deadline', 'minutes', 'reminders'];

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

const SLOT_FIELD = {
  places: 'placeIds',
  deadline: 'deadline',
  minutes: 'minutes',
  reminders: 'reminderTimes',
} as const satisfies Record<CoachSlot, keyof CoachChange>;

/** The slots an answer gives, in asking order. */
export const slotsOf = (change: CoachChange): CoachSlot[] =>
  SLOT_ORDER.filter((slot) => change[SLOT_FIELD[slot]] !== undefined);

export const isAnswered = (answers: CoachAnswers, slot: CoachSlot) =>
  answers[SLOT_FIELD[slot]] !== undefined;

// ---- Facts: the learner's numbers, from the planning engine (read by the app) --------------

/**
 * `established`: words with memory established now (study/memory.ts). `retention`: the
 * learner's FSRS memory target, in percent (Settings).
 */
export type LibraryFacts = {
  total: number;
  established: number;
  dueToday: number;
  retention: number;
};
/** The chosen places together (cards counted once). */
export type PlaceFacts = { name: string; total: number; notStarted: number; dueToday: number };
/** The plan for the chosen places and deadline (and minutes, if answered). */
export type PlanFacts = {
  /** Days from today to the deadline, both included. */
  days: number;
  dailyNew: number;
  busiestMinutes: number;
  overdueReviews: number;
  overdueMinutes: number;
  /** Does the busiest day fit the minutes? (true without a limit) */
  fits: boolean;
  /** When it does not fit: minutes that would (or null). */
  minutesNeeded: number | null;
  /** Today's share, for the message after saving. */
  todayNew: number;
  todayMinutes: number;
  /** Words in the goal. */
  words: number;
  /** When it does not fit: every word in two steps at the same minutes, or null. */
  journey: CoachJourney | null;
  /**
   * When it does not fit: reviews of words already started need more than the minutes on some
   * day before any new word, so no deadline or folder choice can help (reviews of every
   * started word count, whatever the goal's folders, and a later deadline only adds days).
   */
  reviewsFill: boolean;
  /**
   * At its own pace: the adaptive forecast's day every word is first studied (null: none
   * within a year). The plan always fits its minutes (new words wait for room). null otherwise.
   */
  ownPace: { finishOn: DayKey | null } | null;
};
export type CoachFacts = {
  library: LibraryFacts;
  places: PlaceFacts | null;
  plan: PlanFacts | null;
  /**
   * With places and minutes a day but no deadline: the deadline to recommend, the first of
   * the usual choices (1 week, 2 weeks, 1 month) that fits the minutes, else the earliest
   * day that does; null when no day within a year fits. Left out otherwise (not worked out).
   */
  suggestedDeadline?: DayKey | null;
};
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

/** Reads the facts for a set of answers (the app passes the planning engine; tests a fake). */
export type FactsOf = (answers: CoachAnswers) => CoachFacts;

// ---- Messages -------------------------------------------------------------------------------

/** A sentence: a key in the `coach` i18n page and its values (dates as DayKey, times as lists). */
export type CoachLine = { key: CoachKey; params?: Record<string, string | number | string[]> };
export type CoachKey =
  | 'greet'
  | 'greetDue'
  | 'greetEmpty'
  | 'askPlaces'
  | 'askDeadline'
  | 'askMinutes'
  | 'recommendMinutes'
  | 'askReminders'
  | 'ackPlacesNew'
  | 'ackPlacesMixed'
  | 'ackPlacesAllStarted'
  | 'ackPlacesEmpty'
  | 'ackPlacesDue'
  | 'ackDeadline'
  | 'ackDeadlineToday'
  | 'ackDeadlineReviewOnly'
  | 'ackMinutesFit'
  | 'ackNoLimit'
  | 'ackMinutesTight'
  | 'ackMinutesSevere'
  | 'fixOffer'
  | 'noFitReviews'
  | 'noFitYear'
  | 'recommendHigh'
  | 'tightAcceptedSevere'
  | 'ackJourney'
  | 'ackJourneyOpen'
  | 'ackOverdue'
  | 'ackReminders'
  | 'ackNoReminders'
  | 'tightAccepted'
  | 'editPlaces'
  | 'editDeadline'
  | 'editMinutes'
  | 'editReminders'
  | 'planReady'
  | 'planUpdated'
  | 'notUnderstood'
  | 'notReadOffline'
  | 'notReadBusy'
  | 'notReadTimeout'
  | 'notReadRemindersOff'
  | 'notReadFolders'
  | 'confirmed'
  | 'confirmedReviews'
  | 'recommendDeadlineLater'
  | 'recommendDeadline'
  | 'recommendDeadlineNoLimit'
  | 'recommendMinutesUnknown'
  | 'recommendReminders'
  | 'recommendPlan'
  | 'recommendFixJourney'
  | 'recommendFixMinutes'
  | 'recommendFixOwnPace'
  | 'restartConfirm'
  | 'restartCancelled'
  | 'topicFsrs'
  | 'topicForgotten'
  | 'topicEstablished'
  | 'topicWorkload'
  | 'topicWorkloadUnknown'
  | 'topicMissedDays'
  | 'topicMissedDaysJourney'
  | 'topicFinish'
  | 'topicFinishTight'
  | 'topicFinishJourney'
  | 'topicFinishJourneyOpen'
  | 'topicFinishSuggested'
  | 'topicFinishNone'
  | 'topicFinishUnknown'
  | 'topicAdjust'
  | 'topicOther'
  | 'whatIfClarify'
  | 'whatIfDeadline'
  | 'whatIfFits'
  | 'whatIfTight'
  | 'whatIfNoLimit'
  | 'whatIfUnknown'
  | 'whatIfReminders'
  | 'whatIfNoReminders'
  | 'whatIfSame'
  | 'whatIfAsk'
  | 'whatIfKept'
  | 'ackOwnPace'
  | 'ackOwnPaceMinutes'
  | 'ackOwnPaceOpen'
  | 'ownPaceNeedsMinutes'
  | 'recommendOwnPace'
  | 'whatIfOwnPace'
  | 'whatIfOwnPaceOpen'
  | 'whatIfOwnPaceMinutes'
  | 'aiReply'
  | 'offerIntro'
  | 'offerKept'
  | 'recommendStarter';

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

export type CoachEntry =
  | { id: number; from: 'coach'; lines: CoachLine[]; ask: CoachAsk | null }
  /** `text`: what the learner typed; otherwise the answer is shown from `change`. */
  | { id: number; from: 'learner'; change: CoachChange; text: string | null };

export type CoachState = {
  answers: CoachAnswers;
  entries: CoachEntry[];
  /** A slot the learner chose to change: asked again before anything else. */
  editing: CoachSlot | null;
  /** The learner chose to keep minutes that do not fit (until something changes). */
  tightAccepted: boolean;
  /**
   * The learner doesn't know the deadline yet: the minutes are asked first, then a deadline
   * that fits them is recommended.
   */
  deadlineLater: boolean;
  confirmed: boolean;
  /** What the learner said earlier that still matters (see PREFERENCES). */
  preferences: Preference[];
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
const NOT_READ_KEY: Record<NotReadReason, CoachKey> = {
  unclear: 'notUnderstood',
  offline: 'notReadOffline',
  busy: 'notReadBusy',
  timeout: 'notReadTimeout',
  remindersOff: 'notReadRemindersOff',
  folders: 'notReadFolders',
};

/**
 * What the AI adds to an event it chose (v5): its words, with the facts already filled in by
 * the app, shown first in the coach's message; and preferences to keep.
 */
export type AiNotes = { reply?: string | null; remember?: Preference[] };

export type CoachEvent = (
  | { type: 'start' }
  /** An answer: tapped (`text` null) or read from typed text (one or more slots). */
  | { type: 'answer'; change: CoachChange; text: string | null }
  /**
   * Typed text that gave no answer, and why: the coach says so and asks again. `text` null:
   * not shown as sent (it never reached the AI and goes back to the input box).
   */
  | { type: 'notUnderstood'; text: string | null; reason: NotReadReason }
  /** The learner tapped an earlier answer to change it. */
  | { type: 'edit'; slot: CoachSlot }
  /**
   * Back one question (typed: `text`, shown as sent): the one before the current question;
   * from the plan, reminders; from a goal that doesn't fit, the minutes. Answers are kept.
   */
  | { type: 'back'; text: string | null }
  /**
   * "I don't know" / "what do you recommend?" (typed: `text`): the engine's recommendation for
   * what is asked, never applied without a tap; answers are kept. Not knowing the deadline
   * asks the minutes first, then suggests a deadline that fits them.
   */
  | {
      type: 'recommend';
      text: string | null;
      /** Starter plans from the engine, for a daily time the coach can't work out alone. */
      options?: CoachOption[];
    }
  /** A question about planning or memory (typed): answered, then the open question again. */
  | { type: 'question'; topic: CoachTopic; text: string | null }
  /**
   * A question with values ("Is 10 minutes enough?"): previewed, applied only with a tap (an
   * `answer`). `clarify`: the AI couldn't tell if it was a change or a question.
   */
  | { type: 'whatIf'; change: CoachChange; text: string | null; clarify?: boolean }
  /** "Keep as is" after a what-if: nothing changes. */
  | { type: 'whatIfKeep' }
  /** Start over: asked first (`restartAsk`); `restart` clears it all, `restartCancel` goes on. */
  | { type: 'restartAsk'; text: string | null }
  | { type: 'restartCancel' }
  | { type: 'restart' }
  | { type: 'keepTight' }
  | { type: 'finalCheck'; on: boolean }
  /** The plan card's target (90/95/100%) was changed. */
  | { type: 'coverageTarget'; target: Target }
  /** The plan was saved (the app saves first, then sends this). */
  | { type: 'confirmed' }
  /**
   * Starter plans offered (v5: the AI picked them among the engine's; ids already checked).
   */
  | {
      type: 'offer';
      options: CoachOption[];
      recommended: string | null;
      complete: boolean;
      text: string | null;
    }
  /** The learner chose an offered plan (a tap): applied as an answer. */
  | { type: 'offerPick'; id: string }
  /** "None of these": nothing changes. */
  | { type: 'offerKeep' }
  /** The AI's words only (a clarifying question): the same question stays open. */
  | { type: 'say'; text: string | null }
  /** The AI moves to another question (typed `text`). */
  | { type: 'ask'; slot: CoachSlot; text: string | null }
) &
  AiNotes;

export const initialCoachState = (): CoachState => ({
  answers: { finalCheck: false },
  entries: [],
  editing: null,
  tightAccepted: false,
  deadlineLater: false,
  confirmed: false,
  preferences: [],
});

/** The next thing to ask: a slot being changed, else the first unanswered one, else the plan. */
export function nextQuestion(
  state: Pick<CoachState, 'answers' | 'editing'> & { deadlineLater?: boolean },
): CoachSlot | 'plan' {
  if (state.editing) return state.editing;
  const order = state.deadlineLater ? DEADLINE_LATER_ORDER : SLOT_ORDER;
  return order.find((slot) => !isAnswered(state.answers, slot)) ?? 'plan';
}

/** The order when the learner doesn't know the deadline: the minutes first, to suggest one. */
const DEADLINE_LATER_ORDER: readonly CoachSlot[] = ['places', 'minutes', 'deadline', 'reminders'];

const ASK_KEY: Record<CoachSlot, CoachKey> = {
  places: 'askPlaces',
  deadline: 'askDeadline',
  minutes: 'askMinutes',
  reminders: 'askReminders',
};
const EDIT_KEY: Record<CoachSlot, CoachKey> = {
  places: 'editPlaces',
  deadline: 'editDeadline',
  minutes: 'editMinutes',
  reminders: 'editReminders',
};

/** Slots whose value differs between two sets of answers, in asking order. */
function changedSlots(before: CoachAnswers, after: CoachAnswers): CoachSlot[] {
  return SLOT_ORDER.filter(
    (slot) => JSON.stringify(before[SLOT_FIELD[slot]]) !== JSON.stringify(after[SLOT_FIELD[slot]]),
  );
}

/** The acknowledgement of a changed slot, with the learner's numbers. */
function acknowledge(
  slot: CoachSlot,
  answers: CoachAnswers,
  facts: CoachFacts,
  withOverdue = true,
): CoachLine[] {
  const { places, plan } = facts;
  switch (slot) {
    case 'places': {
      if (!places) return [];
      const name = places.name;
      const lines: CoachLine[] = [];
      if (places.notStarted === places.total) {
        lines.push({ key: 'ackPlacesNew', params: { name, count: places.total } });
      } else if (places.notStarted === 0) {
        lines.push({ key: 'ackPlacesAllStarted', params: { name, count: places.total } });
      } else {
        lines.push({
          key: 'ackPlacesMixed',
          params: {
            name,
            count: places.total,
            started: places.total - places.notStarted,
            notStarted: places.notStarted,
          },
        });
      }
      if (places.dueToday > 0)
        lines.push({ key: 'ackPlacesDue', params: { count: places.dueToday } });
      return lines;
    }
    case 'deadline': {
      if (answers.deadline === OWN_PACE) return [{ key: 'ackOwnPace' }];
      if (!plan || !answers.deadline) return [];
      const date = answers.deadline;
      if (plan.dailyNew === 0) {
        return [{ key: 'ackDeadlineReviewOnly', params: { date, days: plan.days } }];
      }
      if (plan.days === 1) return [{ key: 'ackDeadlineToday', params: { count: plan.dailyNew } }];
      return [{ key: 'ackDeadline', params: { date, days: plan.days, count: plan.dailyNew } }];
    }
    case 'minutes': {
      if (!plan || answers.minutes === undefined) return [];
      const lines: CoachLine[] = plan.ownPace
        ? // At its own pace: the time always fits; the estimate, or none yet.
          [
            plan.ownPace.finishOn
              ? {
                  key: 'ackOwnPaceMinutes',
                  params: {
                    minutes: answers.minutes ?? 0,
                    count: plan.todayNew,
                    finish: plan.ownPace.finishOn,
                  },
                }
              : { key: 'ackOwnPaceOpen', params: { minutes: answers.minutes ?? 0 } },
          ]
        : answers.minutes === null
          ? [{ key: 'ackNoLimit', params: { busiest: plan.busiestMinutes } }]
          : plan.fits
            ? [
                {
                  key: 'ackMinutesFit',
                  params: { minutes: answers.minutes, busiest: plan.busiestMinutes },
                },
              ]
            : []; // a goal that does not fit gets its own message (see fitLines)
      if (withOverdue && plan.overdueReviews > 0) {
        lines.push({
          key: 'ackOverdue',
          params: { count: plan.overdueReviews, minutes: plan.overdueMinutes },
        });
      }
      return lines;
    }
    case 'reminders': {
      const times = answers.reminderTimes ?? [];
      return times.length === 0
        ? [{ key: 'ackNoReminders' }]
        : [{ key: 'ackReminders', params: { times } }];
    }
  }
}

/** Minutes were given and the goal does not fit them (and the learner has not accepted that). */
function doesNotFit(state: CoachState, facts: CoachFacts): boolean {
  return (
    !state.tightAccepted &&
    typeof state.answers.minutes === 'number' &&
    facts.plan !== null &&
    !facts.plan.fits
  );
}

/** The coach's reply once the answers are as in `state`: acknowledgements, then what is next. */
function reply(
  state: CoachState,
  lines: CoachLine[],
  facts: CoachFacts,
  wasComplete: boolean,
): CoachEntry {
  const id = state.entries.length;
  if (doesNotFit(state, facts)) {
    const plan = facts.plan!;
    const minutes = state.answers.minutes!;
    const needed = plan.busiestMinutes;
    const severe = isSevere(needed, minutes);
    const more = plan.minutesNeeded === null ? null : recommendedMinutes(plan.minutesNeeded);
    const fixLines: CoachLine[] = [
      severe
        ? {
            key: 'ackMinutesSevere',
            params: { minutes, needed, times: Math.round((needed / minutes) * 10) / 10 },
          }
        : { key: 'ackMinutesTight', params: { minutes, needed } },
    ];
    // No journey: say why (only what the engine showed), and offer nothing it can't confirm.
    if (!plan.journey) {
      fixLines.push({ key: plan.reviewsFill ? 'noFitReviews' : 'noFitYear', params: { minutes } });
    }
    // At my own pace always fits the time (new words wait for room): something always works.
    fixLines.push({ key: 'fixOffer' });
    return {
      id,
      from: 'coach',
      lines: [...lines, ...fixLines],
      ask: { kind: 'fix', journey: plan.journey, minutes: more, words: plan.words, severe },
    };
  }
  const next = nextQuestion(state);
  if (next === 'plan') {
    return {
      id,
      from: 'coach',
      lines: [...lines, { key: wasComplete ? 'planUpdated' : 'planReady' }],
      ask: { kind: 'plan' },
    };
  }
  if (next === 'deadline' && state.deadlineLater) {
    return { id, ...deadlineSuggestion(state.answers, lines, facts, state.editing === 'deadline') };
  }
  return { id, ...question(state, next, lines, facts) };
}

/**
 * Asks for the deadline with the engine's suggestion for the minutes (`facts` read without a
 * deadline). Nothing is chosen for the learner: the day is marked among the options.
 */
function deadlineSuggestion(
  answers: CoachAnswers,
  lines: CoachLine[],
  facts: CoachFacts,
  editing: boolean,
): Omit<Extract<CoachEntry, { from: 'coach' }>, 'id'> {
  const ask: CoachLine = { key: editing ? EDIT_KEY.deadline : ASK_KEY.deadline };
  const { minutes } = answers;
  if (minutes === null) {
    return {
      from: 'coach',
      lines: [...lines, { key: 'recommendDeadlineNoLimit' }, ask],
      ask: { kind: 'question', slot: 'deadline' },
    };
  }
  const suggested = facts.suggestedDeadline;
  if (minutes === undefined || suggested === undefined) {
    return { from: 'coach', lines: [...lines, ask], ask: { kind: 'question', slot: 'deadline' } };
  }
  if (suggested === null) {
    // No day within a year fits these minutes: at my own pace does (new words wait for room).
    return {
      from: 'coach',
      lines: [...lines, { key: 'recommendOwnPace', params: { minutes } }],
      ask: { kind: 'question', slot: 'deadline', suggested: OWN_PACE },
    };
  }
  return {
    from: 'coach',
    lines: [...lines, { key: 'recommendDeadline', params: { minutes, date: suggested } }],
    ask: { kind: 'question', slot: 'deadline', suggested },
  };
}

/**
 * Asks for `slot` (again, if the learner is changing it). Before asking for minutes, the coach
 * recommends a realistic daily time from the plan.
 */
function question(
  state: Pick<CoachState, 'editing'>,
  slot: CoachSlot,
  lines: CoachLine[],
  facts: CoachFacts,
): Omit<Extract<CoachEntry, { from: 'coach' }>, 'id'> {
  const ask: CoachLine = { key: state.editing === slot ? EDIT_KEY[slot] : ASK_KEY[slot] };
  if (slot === 'minutes' && facts.plan && facts.plan.busiestMinutes > 0) {
    const needed = facts.plan.busiestMinutes;
    const recommended = recommendedMinutes(needed);
    // More than an hour: no recommendation; the learner picks (or types) the time they have.
    if (recommended === null) {
      return {
        from: 'coach',
        lines: [...lines, { key: 'recommendHigh', params: { needed } }, ask],
        ask: { kind: 'question', slot },
      };
    }
    return {
      from: 'coach',
      lines: [...lines, { key: 'recommendMinutes', params: { needed, minutes: recommended } }, ask],
      ask: { kind: 'question', slot, recommended },
    };
  }
  return { from: 'coach', lines: [...lines, ask], ask: { kind: 'question', slot } };
}

/** An entry before it gets its id (Omit per variant: plain Omit would merge them). */
type NewEntry = CoachEntry extends infer E ? (E extends CoachEntry ? Omit<E, 'id'> : never) : never;

const withEntry = (state: CoachState, entry: NewEntry): CoachState => ({
  ...state,
  entries: [...state.entries, { ...entry, id: state.entries.length } as CoachEntry],
});

/**
 * Starter plans at my own pace (the engine's), for a learner who knows neither the deadline nor
 * the daily time: a few daily times with their estimates; the smallest time with an estimate
 * is recommended. null when the engine has none.
 */
function starterOffer(
  state: CoachState,
  options: CoachOption[],
  resume: CoachAsk,
): CoachState | null {
  const own = options.filter((o) => o.change.deadline === OWN_PACE).slice(0, 3);
  if (own.length === 0) return null;
  const recommended = own.find((o) => o.finishOn !== null)?.id ?? null;
  return withEntry(state, {
    from: 'coach',
    lines: [{ key: 'recommendStarter' }],
    ask: { kind: 'offer', options: own, recommended, complete: false, resume },
  });
}

/** The coach's recommendation for what is asked now (see the `recommend` event). */
function recommend(
  state: CoachState,
  text: string | null,
  factsOf: FactsOf,
  options: CoachOption[] = [],
): CoachState {
  const ask = openAsk(currentAsk(state));
  if (!ask || ask.kind === 'start' || ask.kind === 'addCards' || ask.kind === 'restart') {
    return state;
  }
  if (ask.kind === 'question' && ask.slot === 'places') return state; // tap-only, no typing
  const said = text === null ? state : withEntry(state, { from: 'learner', change: {}, text });
  const { answers } = said;
  const facts = factsOf(answers);
  const again = (lines: CoachLine[]) => withEntry(said, { from: 'coach', lines, ask });

  if (ask.kind === 'question') {
    switch (ask.slot) {
      case 'deadline': {
        if (answers.minutes === undefined) {
          // Not enough to work out a date: the minutes first, then a deadline that fits them.
          const next = { ...said, deadlineLater: true, editing: null };
          return withEntry(
            next,
            question(next, 'minutes', [{ key: 'recommendDeadlineLater' }], factsOf(answers)),
          );
        }
        const withoutDeadline = factsOf({ ...answers, deadline: undefined });
        return withEntry(
          said,
          deadlineSuggestion(answers, [], withoutDeadline, said.editing === 'deadline'),
        );
      }
      case 'minutes': {
        if (facts.plan && facts.plan.busiestMinutes > 0) {
          return withEntry(said, question(said, 'minutes', [], facts));
        }
        // No deadline to work a time out from: starter plans at my own pace, if any.
        return starterOffer(said, options, ask) ?? again([{ key: 'recommendMinutesUnknown' }]);
      }
      case 'reminders':
        return again([{ key: 'recommendReminders' }]);
    }
  }
  if (ask.kind === 'fix') {
    if (ask.journey) return again([{ key: 'recommendFixJourney' }]);
    if (ask.minutes !== null) return again([{ key: 'recommendFixMinutes' }]);
    return again([{ key: 'recommendFixOwnPace' }]);
  }
  // The plan: if it was kept although it doesn't fit, the choices that fit come again.
  if (state.tightAccepted && facts.plan && !facts.plan.fits) {
    const next = { ...said, tightAccepted: false };
    return withEntry(next, reply(next, [], facts, true));
  }
  return again([{ key: 'recommendPlan' }]);
}

/**
 * Whether typed messages are taken now: not on the folders question (tap-only), "Start over?",
 * after saving or with an empty library.
 */
function canType(ask: CoachAsk | null): ask is CoachAsk {
  const open = openAsk(ask);
  if (!open || open.kind === 'start' || open.kind === 'addCards' || open.kind === 'restart') {
    return false;
  }
  return !(open.kind === 'question' && open.slot === 'places');
}

/** What the learner is answering now: under a what-if, the question it interrupted. */
const openAsk = (ask: CoachAsk | null): CoachAsk | null =>
  ask?.kind === 'whatIf' || ask?.kind === 'offer' ? ask.resume : ask;

/** Back to what was asked: a question is asked again; options on screen speak for themselves. */
function askAgain(state: Pick<CoachState, 'editing'>, ask: CoachAsk | null): CoachLine[] {
  if (ask?.kind !== 'question' || ask.slot === 'places') return [];
  return [{ key: state.editing === ask.slot ? EDIT_KEY[ask.slot] : ASK_KEY[ask.slot] }];
}

const percent = (value: number) => Math.round(value * 100);

/** The answer to a question: fixed facts, or the learner's numbers from the engine. */
function topicLines(topic: CoachTopic, answers: CoachAnswers, facts: CoachFacts): CoachLine[] {
  const { library, plan } = facts;
  switch (topic) {
    case 'fsrs':
      return [{ key: 'topicFsrs', params: { retention: library.retention } }];
    case 'forgotten':
      return [{ key: 'topicForgotten' }];
    case 'established':
      return [
        {
          key: 'topicEstablished',
          params: {
            days: MEMORY_ESTABLISHED.MIN_STABILITY_DAYS,
            recall: percent(MEMORY_ESTABLISHED.MIN_RECALL),
            established: library.established,
            total: library.total,
          },
        },
      ];
    case 'workload':
      return plan
        ? [{ key: 'topicWorkload', params: { count: plan.dailyNew, busiest: plan.busiestMinutes } }]
        : [{ key: 'topicWorkloadUnknown' }];
    case 'missedDays':
      return [
        {
          key:
            answers.journey || answers.deadline === OWN_PACE
              ? 'topicMissedDaysJourney'
              : 'topicMissedDays',
        },
      ];
    case 'finish':
      return finishLines(answers, facts);
    case 'adjust':
      return [{ key: 'topicAdjust' }];
    case 'other':
      return [{ key: 'topicOther' }];
  }
}

/** When every word is started: the deadline, the journey's estimate, or a suggestion. */
function finishLines(answers: CoachAnswers, facts: CoachFacts): CoachLine[] {
  const { plan } = facts;
  const minutes = answers.minutes;
  if (answers.deadline === OWN_PACE) {
    // At its own pace: the adaptive estimate (the same words as a journey's message).
    if (!plan?.ownPace || typeof minutes !== 'number') return [{ key: 'topicFinishUnknown' }];
    return plan.ownPace.finishOn
      ? [{ key: 'topicFinishJourney', params: { minutes, finish: plan.ownPace.finishOn } }]
      : [{ key: 'topicFinishJourneyOpen' }];
  }
  if (answers.journey && typeof minutes === 'number') {
    const { finishOn } = answers.journey;
    return finishOn
      ? [{ key: 'topicFinishJourney', params: { minutes, finish: finishOn } }]
      : [{ key: 'topicFinishJourneyOpen' }];
  }
  if (plan && answers.deadline) {
    return typeof minutes === 'number' && !plan.fits
      ? [{ key: 'topicFinishTight', params: { minutes, date: answers.deadline } }]
      : [{ key: 'topicFinish', params: { date: answers.deadline } }];
  }
  if (typeof minutes === 'number' && facts.suggestedDeadline !== undefined) {
    return facts.suggestedDeadline === null
      ? [{ key: 'topicFinishNone', params: { minutes } }]
      : [{ key: 'topicFinishSuggested', params: { minutes, date: facts.suggestedDeadline } }];
  }
  return [{ key: 'topicFinishUnknown' }];
}

/** The answers with a change applied (a journey made for other answers is dropped). */
function withChange(answers: CoachAnswers, change: CoachChange): CoachAnswers {
  const after: CoachAnswers = { ...answers, ...definedOnly(change) };
  const reshapes = (['placeIds', 'deadline', 'minutes'] as const).some(
    (field) =>
      change[field] !== undefined &&
      JSON.stringify(change[field]) !== JSON.stringify(answers[field]),
  );
  if (change.journey === undefined && reshapes) delete after.journey;
  return after;
}

/** What a change would mean, from the engine (nothing is applied). */
function previewLines(answers: CoachAnswers, change: CoachChange, factsOf: FactsOf): CoachLine[] {
  const after = withChange(answers, change);
  const facts = factsOf(after);
  const { plan } = facts;
  const lines: CoachLine[] = [];
  if (change.deadline !== undefined || change.minutes !== undefined) {
    const minutes = after.minutes;
    if (after.deadline === OWN_PACE) {
      // At its own pace: needs a daily time (no limit can't pace it); then the estimate.
      if (typeof minutes !== 'number') lines.push({ key: 'whatIfOwnPaceMinutes' });
      else if (plan?.ownPace?.finishOn)
        lines.push({ key: 'whatIfOwnPace', params: { minutes, finish: plan.ownPace.finishOn } });
      else lines.push({ key: 'whatIfOwnPaceOpen', params: { minutes } });
    } else if (plan && after.deadline) {
      if (change.deadline !== undefined) {
        lines.push({
          key: 'whatIfDeadline',
          params: { date: after.deadline, count: plan.dailyNew, busiest: plan.busiestMinutes },
        });
      }
      if (minutes === null) {
        lines.push({ key: 'whatIfNoLimit', params: { busiest: plan.busiestMinutes } });
      } else if (minutes !== undefined) {
        lines.push({
          key: plan.fits ? 'whatIfFits' : 'whatIfTight',
          params: { minutes, busiest: plan.busiestMinutes },
        });
      }
    } else if (typeof minutes === 'number' && facts.suggestedDeadline !== undefined) {
      lines.push(...finishLines(after, facts));
    } else {
      lines.push({ key: 'whatIfUnknown' });
    }
  }
  if (change.reminderTimes !== undefined) {
    lines.push(
      change.reminderTimes.length === 0
        ? { key: 'whatIfNoReminders' }
        : { key: 'whatIfReminders', params: { times: change.reminderTimes } },
    );
  }
  return lines;
}

/** Only the parts of a change that differ from the answers now. */
function newParts(answers: CoachAnswers, change: CoachChange): CoachChange {
  return Object.fromEntries(
    Object.entries(definedOnly(change)).filter(
      ([field, value]) =>
        JSON.stringify(value) !== JSON.stringify(answers[field as keyof CoachChange]),
    ),
  ) as CoachChange;
}

/**
 * The question "back" reopens from what is asked now: the one before it; from the plan,
 * reminders; from a goal that doesn't fit, the minutes. null: nothing to go back to.
 */
function backTarget(ask: CoachAsk | null): CoachSlot | null {
  switch (ask?.kind) {
    case 'question':
      return SLOT_ORDER[SLOT_ORDER.indexOf(ask.slot) - 1] ?? null;
    case 'fix':
      return 'minutes';
    case 'plan':
      return 'reminders';
    default:
      return null;
  }
}

/** The latest coach message's ask (what the learner can do now). */
export function currentAsk(state: CoachState): CoachAsk | null {
  for (let i = state.entries.length - 1; i >= 0; i--) {
    const entry = state.entries[i];
    if (entry.from === 'coach') return entry.ask;
  }
  return null;
}

/**
 * One step of the conversation. `factsOf` reads the planning engine for the new answers. The
 * AI's words (v5) open the coach's new message; its preferences are kept.
 */
export function coachStep(state: CoachState, event: CoachEvent, factsOf: FactsOf): CoachState {
  const next = step(state, event, factsOf);
  if (next === state) return state;
  let result = next;
  const reply = event.reply?.trim();
  const last = result.entries.at(-1);
  if (reply && last?.from === 'coach' && last.id >= state.entries.length) {
    const lines: CoachLine[] = [{ key: 'aiReply', params: { text: reply } }, ...last.lines];
    result = { ...result, entries: [...result.entries.slice(0, -1), { ...last, lines }] };
  }
  const remember = [...new Set(event.remember ?? [])].filter(
    (p) => PREFERENCES.includes(p) && !result.preferences.includes(p),
  );
  if (remember.length > 0)
    result = { ...result, preferences: [...result.preferences, ...remember] };
  return result;
}

function step(state: CoachState, event: CoachEvent, factsOf: FactsOf): CoachState {
  if (state.confirmed && event.type !== 'start') return state; // the plan is saved: the talk is over
  switch (event.type) {
    case 'start': {
      const fresh = initialCoachState();
      const { library } = factsOf(fresh.answers);
      if (library.total === 0) {
        return withEntry(fresh, {
          from: 'coach',
          lines: [{ key: 'greetEmpty' }],
          ask: { kind: 'addCards' },
        });
      }
      const lines: CoachLine[] = [
        { key: 'greet', params: { count: library.total, learned: library.established } },
      ];
      if (library.dueToday > 0)
        lines.push({ key: 'greetDue', params: { count: library.dueToday } });
      lines.push({ key: 'askPlaces' });
      return withEntry(fresh, { from: 'coach', lines, ask: { kind: 'question', slot: 'places' } });
    }

    case 'answer': {
      const wasComplete =
        nextQuestion({
          answers: state.answers,
          editing: null,
          deadlineLater: state.deadlineLater,
        }) === 'plan';
      // A journey was worked out for these places, deadline and minutes: a change to any of
      // them needs a new plan (offered again if it still does not fit).
      let answers = withChange(state.answers, event.change);
      // A journey has no last day to check on.
      if (event.change.journey) answers.finalCheck = false;
      // At my own pace: no last day to check on (a journey went with the old deadline); it
      // needs a daily time (no limit can't pace it).
      const ownPaceLines: CoachLine[] = [];
      if (answers.deadline === OWN_PACE) {
        answers.finalCheck = false;
        if (answers.minutes === null) {
          delete answers.minutes;
          ownPaceLines.push({ key: 'ownPaceNeedsMinutes' });
        }
      }
      let facts = factsOf(answers);
      const lines: CoachLine[] = [];
      // Places without cards cannot be a goal: say so and ask again.
      if (event.change.placeIds && facts.places?.total === 0) {
        lines.push({ key: 'ackPlacesEmpty', params: { name: facts.places.name } });
        answers = { ...answers, placeIds: state.answers.placeIds };
        if (state.answers.journey) answers.journey = state.answers.journey;
        facts = factsOf(answers);
      }
      const changed = changedSlots(state.answers, answers);
      const affectsFit = changed.some((slot) => slot !== 'reminders');
      let next: CoachState = withEntry(state, {
        from: 'learner',
        change: event.change,
        text: event.text,
      });
      next = {
        ...next,
        answers,
        // Answering the slot being changed ends the change, even with the same value.
        editing: next.editing && answersSlot(event.change, next.editing) ? null : next.editing,
        tightAccepted: affectsFit ? false : next.tightAccepted,
      };
      for (const slot of changed) lines.push(...acknowledge(slot, answers, facts));
      lines.push(...ownPaceLines);
      // A journey: every word at the learner's pace, in two steps (dates are estimates).
      if (event.change.journey && answers.journey && dayOf(answers.deadline)) {
        const { finishOn } = answers.journey;
        lines.push({
          key: finishOn ? 'ackJourney' : 'ackJourneyOpen',
          params: {
            count: answers.journey.words.length,
            minutes: answers.minutes ?? 0,
            milestone: answers.journey.milestoneWords,
            date: dayOf(answers.deadline)!,
            ...(finishOn ? { finish: finishOn } : {}),
          },
        });
      }
      // A new deadline or new places change the daily share: say the new fit too.
      if (!changed.includes('minutes') && changed.some((s) => s === 'places' || s === 'deadline')) {
        if (answers.minutes !== undefined)
          lines.push(...acknowledge('minutes', answers, facts, false));
      }
      return withEntry(next, reply(next, lines, facts, wasComplete));
    }

    case 'notUnderstood': {
      const next =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      const ask = currentAsk(state);
      return withEntry(next, { from: 'coach', lines: [{ key: NOT_READ_KEY[event.reason] }], ask });
    }

    case 'edit': {
      const next = { ...state, editing: event.slot };
      return withEntry(next, question(next, event.slot, [], factsOf(next.answers)));
    }

    case 'back': {
      const ask = openAsk(currentAsk(state));
      const target = backTarget(ask);
      // Nothing before the first question (folders, which are tap-only), nor from "Start over?".
      if (target === null) return state;
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      const next = { ...said, editing: target };
      return withEntry(next, question(next, target, [], factsOf(next.answers)));
    }

    case 'recommend':
      return recommend(state, event.text, factsOf, event.options);

    case 'offer': {
      const ask = currentAsk(state);
      if (!canType(ask) || event.options.length === 0) return state;
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      const recommended = event.options.some((o) => o.id === event.recommended)
        ? event.recommended
        : null;
      return withEntry(said, {
        from: 'coach',
        // The AI's words say why; without them, the coach's own.
        lines: event.reply ? [] : [{ key: 'offerIntro' }],
        ask: {
          kind: 'offer',
          options: event.options,
          recommended,
          complete: event.complete,
          resume: openAsk(ask),
        },
      });
    }

    case 'offerPick': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'offer') return state;
      const option = ask.options.find((o) => o.id === event.id);
      if (!option) return state;
      // Left all to the coach: what is left gets its quiet default (no reminders for now).
      const rest: CoachChange =
        ask.complete && state.answers.reminderTimes === undefined ? { reminderTimes: [] } : {};
      return coachStep(
        state,
        { type: 'answer', change: { ...option.change, ...rest }, text: null },
        factsOf,
      );
    }

    case 'offerKeep': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'offer') return state;
      return withEntry(state, {
        from: 'coach',
        lines: [{ key: 'offerKept' }, ...askAgain(state, ask.resume)],
        ask: ask.resume,
      });
    }

    case 'say': {
      const ask = currentAsk(state);
      if (!canType(ask) || !event.reply) return state;
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      return withEntry(said, { from: 'coach', lines: [], ask });
    }

    case 'ask': {
      const ask = currentAsk(state);
      if (!canType(ask) || event.slot === 'places') return state;
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      const next = { ...said, editing: event.slot };
      return withEntry(next, question(next, event.slot, [], factsOf(next.answers)));
    }

    case 'question': {
      const ask = currentAsk(state);
      if (!canType(ask)) return state;
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      const lines = topicLines(event.topic, said.answers, factsOf(said.answers));
      return withEntry(said, {
        from: 'coach',
        lines: [...lines, ...askAgain(said, openAsk(ask))],
        ask,
      });
    }

    case 'whatIf': {
      const ask = currentAsk(state);
      if (!canType(ask)) return state;
      const resume = openAsk(ask);
      // Folders are picked by tapping only; a journey is chosen from its own offer.
      const typed: CoachChange = {
        deadline: event.change.deadline,
        minutes: event.change.minutes,
        reminderTimes: event.change.reminderTimes,
      };
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      const change = newParts(said.answers, typed);
      const preview = previewLines(said.answers, typed, factsOf);
      if (Object.keys(change).length === 0) {
        // What the learner has already: the numbers, and nothing to accept.
        return withEntry(said, {
          from: 'coach',
          lines: [...preview, { key: 'whatIfSame' }, ...askAgain(said, resume)],
          ask: resume,
        });
      }
      const clarify: CoachLine[] = event.clarify ? [{ key: 'whatIfClarify' }] : [];
      return withEntry(said, {
        from: 'coach',
        lines: [...clarify, ...preview, { key: 'whatIfAsk' }],
        ask: { kind: 'whatIf', change, resume },
      });
    }

    case 'whatIfKeep': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'whatIf') return state;
      return withEntry(state, {
        from: 'coach',
        lines: [{ key: 'whatIfKept' }, ...askAgain(state, ask.resume)],
        ask: ask.resume,
      });
    }

    case 'restartAsk': {
      const ask = currentAsk(state);
      if (ask?.kind === 'restart') return state;
      const said =
        event.text === null
          ? state
          : withEntry(state, { from: 'learner', change: {}, text: event.text });
      return withEntry(said, {
        from: 'coach',
        lines: [{ key: 'restartConfirm' }],
        ask: { kind: 'restart', resume: ask },
      });
    }

    case 'restartCancel': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'restart') return state;
      return withEntry(state, {
        from: 'coach',
        lines: [{ key: 'restartCancelled' }],
        ask: ask.resume,
      });
    }

    case 'restart':
      // Only after "Start over?" was answered yes. Nothing was saved: the plan is saved only
      // with "Start this plan", which ends the conversation.
      if (currentAsk(state)?.kind !== 'restart') return state;
      return coachStep(initialCoachState(), { type: 'start' }, factsOf);

    case 'keepTight': {
      const next = { ...state, tightAccepted: true };
      const facts = factsOf(next.answers);
      const minutes = next.answers.minutes ?? 0;
      const needed = facts.plan?.busiestMinutes ?? 0;
      const lines: CoachLine[] = [
        {
          key: isSevere(needed, minutes) ? 'tightAcceptedSevere' : 'tightAccepted',
          params: { minutes },
        },
      ];
      return withEntry(next, reply(next, lines, facts, false));
    }

    case 'finalCheck':
      return { ...state, answers: { ...state.answers, finalCheck: event.on } };

    case 'coverageTarget':
      return { ...state, answers: { ...state.answers, coverageTarget: event.target } };

    case 'confirmed': {
      const plan = factsOf(state.answers).plan;
      const next = { ...state, confirmed: true };
      const minutes = Math.max(1, plan?.todayMinutes ?? 1);
      const line: CoachLine =
        plan && plan.todayNew > 0
          ? { key: 'confirmed', params: { count: plan.todayNew, minutes } }
          : { key: 'confirmedReviews', params: { minutes } };
      return withEntry(next, { from: 'coach', lines: [line], ask: { kind: 'start' } });
    }
  }
}

const answersSlot = (change: CoachChange, slot: CoachSlot) =>
  change[SLOT_FIELD[slot]] !== undefined;

/** Drops keys whose value is undefined (so they never erase an answer). */
function definedOnly(change: CoachChange): CoachChange {
  return Object.fromEntries(
    Object.entries(change).filter(([, v]) => v !== undefined),
  ) as CoachChange;
}
