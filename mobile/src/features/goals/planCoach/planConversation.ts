// Study Coach, words first (P4): the planning conversation's state and rules. Pure: no React, no
// database, no timers. The learner picks the words; the coach shows the plan the engine worked
// out (`memorizationPlan`: the recommended daily time and when the target is likely memorized)
// and the learner accepts it or adjusts the time; a deadline only when they ask for one.
//
// Every number the coach says comes from a plan result for the exact request it describes:
// while a plan is being worked out the coach says nothing about it (`pending`; the screen shows
// what it is working on), and a result for an earlier request is never shown for a later one.
// The kind of recommendation (efficient, routine, a usual learner's) stays internal: it only
// chooses the words the coach uses.
import type { CoachTopic, NotReadReason, Preference } from '../coach/coachState';
import { isSendFailure } from '../coach/coachState';
import { daysBetween, type DayKey } from '../goalPlan';
import { meaningfullyFaster } from '../allWordPlan';
import { choosePace, saidSooner, type Pace } from './pace';
import { type DayRange, type Target } from '../memorization';
import {
  NEAR_SHARE,
  PLAN_MINUTES,
  WORKLOAD_SHARE,
  type MemorizationPlan,
  type Milestones,
  type PlanExplanation,
} from '../memorizationPlan';
import { wordsForTarget } from '../memorizationOutlook';
import {
  applyMoves,
  emptyLedger,
  isOpen,
  previewValues,
  valuesOf,
  type Decision,
  type Ledger,
  type Move,
  type Values,
} from './ledger';

const LONGEST = PLAN_MINUTES[PLAN_MINUTES.length - 1];
const SHORTEST = PLAN_MINUTES[0];

export type Confidence = 'personal' | 'provisional';
/** A plan from the engine, with how far the forecast is the learner's own. */
export type PlanResult = { plan: MemorizationPlan; confidence: Confidence };

/** What a plan is worked out for. `minutes` null: the engine recommends the daily time. */
export type PlanRequest = {
  placeIds: string[];
  minutes: number | null;
  deadline: DayKey | null;
  target: Target;
};
export const requestKey = (r: PlanRequest) =>
  JSON.stringify([[...r.placeIds].sort(), r.minutes, r.deadline, r.target]);

/** The chosen words, as the coach describes them. */
export type Selection = { name: string; words: number; notStarted: number };

/** What the learner decided so far. */
export type Draft = {
  placeIds: string[] | null;
  /** The learner's daily time; null: the recommendation. */
  minutes: number | null;
  /** Only when the learner asked for one. */
  deadline: DayKey | null;
  /** null: not asked yet; []: none. */
  reminderTimes: string[] | null;
  /** The most minutes a day (M4.3); null: no limit. Not part of the engine's request. */
  limit: number | null;
  target: Target;
};

/** A line the coach says: a template (planCoach.*) and its values; dates are day keys. */
export type Line = { key: string; params?: Record<string, string | number> };
/** Values that are days (shown in the app's date format). */
export const DATE_PARAMS = ['date', 'late', 'earliest', 'day', 'd90'];
/**
 * Values that are periods, `likely/late` day keys (shown by month: "Aug–Sep"). The 95% milestone
 * is one (P7, 2026-12-11): its runs can split into an early and a late group, so a single day
 * would be more precise than the forecast is.
 */
export const PERIOD_PARAMS = ['period', 'd95'];
/** A period as a line's value (see PERIOD_PARAMS). */
export const periodParam = (range: DayRange) => `${range.likely}/${range.late ?? ''}`;

/** New goals aim at every word (P4b); 90% and 95% are milestones on the way. */
export const ALL_WORDS: Target = 1;

/** A daily time with what it means for the same words (each from its own plan). */
export type TimeOption = {
  minutes: number;
  reached: DayRange | null;
  /** An all-word plan's milestones at this time. */
  milestones?: Milestones;
};

/** What the coach offers after the plan. */
export type ProposalOption =
  | { kind: 'accept'; minutes: number; deadline: DayKey | null }
  | { kind: 'recommended'; minutes: number }
  | { kind: 'lessTime' }
  | { kind: 'sooner' }
  | { kind: 'deadline' }
  | { kind: 'moreMinutes'; minutes: number }
  | { kind: 'laterDay'; day: DayKey }
  | { kind: 'noDeadline' };

export type Ask =
  | { kind: 'places' }
  | { kind: 'addCards' }
  | { kind: 'proposal'; options: ProposalOption[] }
  | { kind: 'times'; options: TimeOption[]; current: number }
  | { kind: 'deadline' }
  | { kind: 'reminders' }
  | { kind: 'card' }
  | { kind: 'whatIf'; draft: Draft; resume: Ask }
  | { kind: 'restart'; resume: Ask | null }
  /** The plan couldn't be worked out (an unexpected error): try again. */
  | { kind: 'retry' }
  | { kind: 'saved' };

/** What the learner said: typed text, or a tap shown as its label. */
export type Said =
  | { kind: 'text'; text: string }
  | { kind: 'places'; placeIds: string[] }
  | { kind: 'minutes'; minutes: number }
  | { kind: 'deadline'; day: DayKey }
  | { kind: 'reminders'; times: string[] }
  /** "Use 20 min a day" (with the deadline, if any). */
  | { kind: 'accept'; minutes: number; deadline: DayKey | null }
  | {
      kind: 'choice';
      choice:
        | 'start'
        | 'recommended'
        | 'lessTime'
        | 'sooner'
        | 'deadline'
        | 'noDeadline'
        | 'changeTime'
        | 'changeReminders'
        | 'whatIfYes'
        | 'whatIfNo'
        | 'restartYes'
        | 'restartNo'
        | 'retry';
    };

export type Entry =
  | { id: number; from: 'coach'; lines: Line[]; ask: Ask | null }
  | { id: number; from: 'learner'; said: Said };

/** How the coach goes on once the plans it needs are worked out. */
type Then =
  /** The plan for the draft (after a change: what changed, compared with `previous`). */
  | { kind: 'plan'; change: Change; previous: PlanResult | null }
  /** Daily times shorter or longer than the plan's, each with its date. */
  | { kind: 'times'; direction: 'less' | 'more' | 'any'; minutes?: number[] }
  /** Finishing sooner when more time doesn't help: why. */
  | { kind: 'why' }
  /** A typed question with values: what it would mean, then "Change it?". */
  | { kind: 'whatIf'; draft: Draft; resume: Ask; clarify: boolean }
  /** A question about when: the plan's dates again. */
  | { kind: 'finish'; resume: Ask };
type Change = 'first' | 'minutes' | 'deadline' | 'noDeadline' | 'recommended' | 'back' | 'pace';

export type Pending = {
  /** Plans needed, in order. */
  requests: PlanRequest[];
  /** An explanation needed (for this plan). */
  explain: PlanRequest | null;
  then: Then;
  /** What the screen says meanwhile (a template). */
  working: Line;
};

export type ConversationState = {
  today: DayKey;
  /** The learner's FSRS desired recall (Settings), in percent: for questions about reviews. */
  retention: number;
  /** Every decision with its origin and confirmation (M4.1); the draft is its values. */
  ledger: Ledger;
  /** The values in effect: always `valuesOf(ledger)`, set only by `decide`. */
  draft: Draft;
  selection: Selection | null;
  /** choosing: words not picked yet; proposing: the plan offered; reviewing: accepted. */
  stage: 'choosing' | 'proposing' | 'reviewing' | 'saved';
  entries: Entry[];
  pending: Pending | null;
  /** Every plan worked out so far, by request (the engine's cache keeps the simulations). */
  plans: Record<string, PlanResult>;
  explanations: Record<string, PlanExplanation>;
  /** Plans that couldn't be worked out. */
  failed: string[];
  /** One-off notes already said (not repeated). */
  told: string[];
  /** Earlier ledgers, for "go back". */
  past: Ledger[];
  /**
   * The pace the coach chose (M4.3, pace.ts) for the decisions in effect (`inputs`): the
   * engine's result read under the learner's limit and wishes. Never a decision: the ledger
   * keeps who decided what; a pace for other inputs is ignored.
   */
  pace: { inputs: string; pace: Pace } | null;
  /**
   * M4.4: the typed turn whose answer the AI may put in words (explain-plan), with what was
   * understood; null otherwise. Kept while the plans are worked out; any other event ends it.
   */
  voice: { turn: number; text: string; moves: Understood[] } | null;
  nextId: number;
};

export type Event =
  | { type: 'start'; cards: number }
  | { type: 'places'; placeIds: string[]; selection: Selection }
  | { type: 'accept' }
  | { type: 'recommended'; text?: string }
  | { type: 'lessTime'; text?: string }
  | { type: 'sooner'; text?: string }
  | { type: 'changeTime' }
  | { type: 'askDeadline'; text?: string }
  | { type: 'askReminders'; text?: string }
  | { type: 'minutes'; minutes: number; text?: string }
  | { type: 'deadline'; day: DayKey; text?: string }
  | { type: 'noDeadline'; text?: string }
  | { type: 'reminders'; times: string[]; text?: string }
  /** Several values typed at once ("20 min, by 12/20"). */
  | {
      type: 'values';
      text: string;
      minutes?: number | null;
      deadline?: DayKey | null;
      reminderTimes?: string[];
    }
  | { type: 'planned'; request: PlanRequest; result: PlanResult }
  | { type: 'explained'; request: PlanRequest; explanation: PlanExplanation }
  | { type: 'planFailed'; request: PlanRequest }
  | { type: 'retry' }
  | {
      type: 'whatIf';
      text: string;
      minutes?: number | null;
      deadline?: DayKey | null;
      clarify: boolean;
    }
  | { type: 'whatIfYes' }
  | { type: 'whatIfNo' }
  | { type: 'question'; topic: CoachTopic; text: string }
  | { type: 'back'; text: string }
  | { type: 'restartAsk'; text?: string }
  | { type: 'restart' }
  | { type: 'restartCancel' }
  /** The AI's words only (it asks something back); nothing changes. */
  | { type: 'say'; text: string }
  | { type: 'notUnderstood'; text: string | null; reason: NotReadReason }
  | { type: 'confirmed'; today: { newWords: number; reviews: number; minutes: number } }
  /** A typed message as the AI understood it (v6, M4.2): its moves, in the learner's order. */
  | { type: 'understood'; text: string; moves: Understood[] }
  /** M4.4: the AI's opening words for a coach entry (null: none usable; the templates stay). */
  | { type: 'voiced'; entryId: number; text: string | null };

/**
 * What a typed message did (interpret-goal v6, checked on the server and again on the phone):
 * the ledger's moves, plus going back, starting over and asking for other words.
 */
export type Understood = Move | { kind: 'changeWords' } | { kind: 'back' } | { kind: 'restart' };

/** The AI's reply opens the coach's next message; `remember` is kept (as inferred preferences). */
export type Notes = { reply?: string | null; remember?: Preference[] };

export function initialState(
  today: DayKey,
  retention: number,
  /** All words (the default); 90% or 95% only for the legacy path's tests (removed in P6). */
  target: Target = ALL_WORDS,
): ConversationState {
  const ledger = emptyLedger(target);
  return {
    today,
    retention,
    ledger,
    draft: valuesOf(ledger),
    selection: null,
    stage: 'choosing',
    entries: [],
    pending: null,
    plans: {},
    explanations: {},
    failed: [],
    told: [],
    past: [],
    pace: null,
    voice: null,
    nextId: 1,
  };
}

// ---- Reading the state ----------------------------------------------------------------------

export const requestOf = (draft: Draft): PlanRequest | null =>
  draft.placeIds
    ? {
        placeIds: draft.placeIds,
        minutes: draft.minutes,
        deadline: draft.deadline,
        target: draft.target,
      }
    : null;

/** What the pace depends on: the request as decided, the limit, a said wish to go faster. */
const paceInputs = (state: ConversationState) =>
  JSON.stringify([requestOf(state.draft), state.draft.limit, saidSooner(state.ledger)]);

/** The coach's pace for the decisions in effect, or null (none, or chosen for others). */
function paceOf(state: ConversationState): Pace | null {
  return state.pace && state.pace.inputs === paceInputs(state) ? state.pace.pace : null;
}

/** The daily time the coach chose in place of the engine's (a pace with minutes), or null. */
const pacedMinutes = (state: ConversationState) =>
  state.draft.minutes === null ? (paceOf(state)?.minutes ?? null) : null;

/** The request the plan in effect is worked out for: the decisions, at the coach's pace. */
export function planRequest(state: ConversationState): PlanRequest | null {
  const request = requestOf(state.draft);
  const minutes = pacedMinutes(state);
  return request && minutes !== null ? { ...request, minutes } : request;
}

/** The plan for the draft as it is now, or null while it is being worked out. */
export function currentPlan(state: ConversationState): PlanResult | null {
  const request = planRequest(state);
  return request ? (state.plans[requestKey(request)] ?? null) : null;
}

/**
 * The draft as the learner sees it while the plan is discussed (M4.5): the words, the plan's
 * daily time, the engine's recommendation when it is relevant, the learner's limit and the
 * deadline. Only decided values (a suggestion waiting for a yes is not shown); no word about
 * who decided. Null before the words are chosen and once the plan card or the saved plan
 * shows it all.
 */
export type DraftSummary = {
  words: Selection;
  /** The plan's daily time; null while it is being worked out. */
  minutes: number | null;
  /** The plan's time is the engine's recommendation. */
  isRecommended: boolean;
  /** The engine's recommendation, when the plan's time differs from it. */
  recommended: number | null;
  limit: number | null;
  deadline: DayKey | null;
  /** The daily time and the deadline can be changed with a tap now (nothing being worked out). */
  editable: boolean;
};

export function draftSummary(state: ConversationState): DraftSummary | null {
  if (state.stage !== 'proposing' || !state.selection) return null;
  // A plan being worked out is not the current one yet: no time shown until it is.
  const plan = currentPlan(state)?.plan ?? null;
  const minutes = plan?.minutes ?? null;
  const isRecommended = plan !== null && plan.minutes === plan.recommendedMinutes;
  return {
    words: state.selection,
    minutes,
    isRecommended,
    recommended: plan && !isRecommended ? plan.recommendedMinutes : null,
    limit: state.draft.limit,
    deadline: state.draft.deadline,
    // Defensive: nothing to tap while anything (an explanation too) is being worked out.
    editable: plan !== null && state.pending === null,
  };
}

/** What the coach is waiting for the learner to do: the latest message's options. */
export function currentAsk(state: ConversationState): Ask | null {
  if (state.pending) return null;
  const last = state.entries[state.entries.length - 1];
  return last?.from === 'coach' ? last.ask : null;
}

/** The next thing to work out, or null: a plan, or an explanation of one. */
export function nextWork(
  state: ConversationState,
): { kind: 'plan'; request: PlanRequest } | { kind: 'explain'; request: PlanRequest } | null {
  const { pending } = state;
  if (!pending) return null;
  const missing = pending.requests.find(
    (r) => !(requestKey(r) in state.plans) && !state.failed.includes(requestKey(r)),
  );
  if (missing) return { kind: 'plan', request: missing };
  if (pending.explain && !(requestKey(pending.explain) in state.explanations)) {
    return { kind: 'explain', request: pending.explain };
  }
  return null;
}

/** The goal to save: only once the plan for the draft is known. */
// ---- Voicing a turn (M4.4) -------------------------------------------------------------------
//
// After a typed message, the coach's answer may open with the AI's reaction (explain-plan): one
// sentence showing it understood the learner's situation (circumstances, wishes, worries,
// changes of mind). It names no number and states no decision: the app's own lines that follow
// say what changed, the decision and its reason, the dates, the options and the question. A
// second call is made only when the turn is about more than a value: a choice the coach made
// for the learner's wish or limit, or a reaction the AI already judged needed, next to a plan.

/**
 * Lines the AI's words replace: only a first reaction and a plain "Got it.". Every
 * acknowledgement of a value, every decision and its reason stay the app's own (live
 * evaluation 2026-12-12: the AI's own reasons were sometimes wrong).
 */
const SPOKEN: ReadonlySet<string> = new Set(['aiReply', 'noted']);
/** Lines that say there is something to explain (more than an acknowledgement). */
const WORTH_VOICING: ReadonlySet<string> = new Set([
  'aiReply',
  'shortAlready',
  'limitOverMinutes',
  'limitDropped',
  'paceFaster',
  'paceFasterWithinLimit',
  'paceNotFasterWithinLimit',
  'paceLimit',
]);
const VOICED_ASKS: ReadonlySet<Ask['kind']> = new Set(['proposal', 'whatIf', 'times', 'card']);

/** The coach entry the AI may voice now, or null. */
function voiceTarget(state: ConversationState): Extract<Entry, { from: 'coach' }> | null {
  if (!state.voice || state.pending) return null;
  const entry = state.entries[state.entries.length - 1];
  if (entry?.from !== 'coach' || entry.id < state.voice.turn || !entry.ask) return null;
  if (!VOICED_ASKS.has(entry.ask.kind)) return null;
  if (!entry.lines.some((l) => WORTH_VOICING.has(l.key))) return null;
  return voicedPlan(state, entry) ? entry : null;
}

/** The plan the entry is about: a what-if's preview, else the plan in effect. */
function voicedPlan(
  state: ConversationState,
  entry: Extract<Entry, { from: 'coach' }>,
): PlanResult | null {
  if (entry.ask?.kind === 'whatIf') {
    const request = requestOf(entry.ask.draft);
    return request ? (state.plans[requestKey(request)] ?? null) : null;
  }
  return currentPlan(state);
}

export type VoiceRequest = {
  entryId: number;
  /** The learner's message. */
  text: string;
  understood: Understood[];
  preferences: { kind: Preference; by: 'learner' | 'inferred' }[];
  plan: {
    timeBy: Decision<unknown>['origin'];
    recommendation: MemorizationPlan['recommendation'];
    pace: Pace['reason'] | null;
    provisional: boolean;
    moreTimeHelps: boolean;
    changed: boolean;
    deadline: {
      likelihood: 'likely' | 'possible' | 'unlikely' | 'unknown';
      reason: string | null;
    } | null;
    reasons: string[];
  };
  /** The app's lines the AI's words replace: what they must say (the decision, its reason). */
  replaces: Line[];
  /** The entry's own lines that stay after the AI's words. */
  following: Line[];
  next: 'proposal' | 'whatIf' | 'times' | 'card' | 'other';
};

/**
 * The coach entry kept out of sight while a typed turn's answer is completed (its plans worked
 * out, then perhaps its words written), so nothing shown is replaced afterwards; or null.
 */
export function voiceHidden(state: ConversationState): number | null {
  if (!state.voice) return null;
  const entry = state.entries[state.entries.length - 1];
  if (entry?.from !== 'coach' || entry.id < state.voice.turn) return null;
  if (state.pending) return entry.id;
  return voiceTarget(state)?.id ?? null;
}

/** What the AI needs to voice the latest coach entry, or null when nothing is to be voiced. */
export function voiceRequest(state: ConversationState): VoiceRequest | null {
  const entry = voiceTarget(state);
  const result = entry && voicedPlan(state, entry);
  if (!entry || !result || !state.voice) return null;
  const { plan } = result;
  const pace = entry.ask?.kind === 'whatIf' ? null : paceOf(state);
  const check = plan.deadline;
  const request = entry.ask?.kind === 'whatIf' ? requestOf(entry.ask.draft) : planRequest(state);
  return {
    entryId: entry.id,
    text: state.voice.text,
    understood: state.voice.moves,
    preferences: state.ledger.preferences.map((p) => ({ kind: p.kind, by: p.origin })),
    plan: {
      timeBy: pacedMinutes(state) !== null ? 'coach' : state.ledger.minutes.origin,
      recommendation: plan.recommendation,
      pace: pace?.reason ?? null,
      provisional: result.confidence === 'provisional' || plan.allWords?.basis === 'typical',
      moreTimeHelps: plan.allWords ? plan.allWords.faster !== null : plan.moreTimeHelps,
      changed: state.voice.moves.some((m) => CHANGES.has(m.kind)),
      deadline: check
        ? check.estimable
          ? { likelihood: check.likelihood, reason: check.reason }
          : { likelihood: 'unknown', reason: null }
        : null,
      reasons: request ? (state.explanations[requestKey(request)]?.limits ?? []) : [],
    },
    replaces: entry.lines.filter((l) => SPOKEN.has(l.key)),
    following: entry.lines.filter((l) => !SPOKEN.has(l.key)),
    next:
      entry.ask?.kind === 'proposal' ||
      entry.ask?.kind === 'whatIf' ||
      entry.ask?.kind === 'times' ||
      entry.ask?.kind === 'card'
        ? entry.ask.kind
        : 'other',
  };
}

export function goalToSave(state: ConversationState) {
  const result = currentPlan(state);
  const { draft } = state;
  if (!result || !draft.placeIds) return null;
  const { plan } = result;
  const check = plan.deadline;
  return {
    placeIds: draft.placeIds,
    minutes: plan.minutes,
    target: draft.target,
    reminderTimes: draft.reminderTimes ?? [],
    // A deadline goal keeps the spread its check simulated (what Today then runs); a flexible
    // goal starts new words as they fit, as its plan was simulated.
    deadline:
      draft.deadline === null
        ? null
        : {
            day: draft.deadline,
            newWords: check?.estimable ? check.newWords : ({ kind: 'ownPace' } as const),
          },
  };
}

// ---- Lines ----------------------------------------------------------------------------------

const percentOf = (target: Target) => Math.round(target * 100);

/** When the target is likely reached: around the date, possibly later. */
function whenLines(reached: DayRange): Line[] {
  if (reached.late === null) return [{ key: 'whenOpen', params: { date: reached.likely } }];
  if (reached.late === reached.likely)
    return [{ key: 'whenSame', params: { date: reached.likely } }];
  return [{ key: 'when', params: { date: reached.likely, late: reached.late } }];
}

/** The plan in words, for the draft it was worked out for. */
function planLines(state: ConversationState, result: PlanResult, chosen: boolean): Line[] {
  const { plan } = result;
  if (plan.allWords) return allWordLines(plan, chosen, result.confidence === 'provisional');
  const words = plan.totalWords;
  const params = {
    minutes: plan.minutes,
    words,
    targetWords: wordsForTarget(plan.target, words),
    percent: percentOf(plan.target),
  };
  if (plan.recommendation === 'usualLearner') {
    // A short record that looks much worse than usual: no date of the learner's own yet.
    const lines: Line[] = [{ key: 'usualLead', params }];
    const typical = plan.typical;
    if (!chosen && typical?.reached) {
      lines.push({
        key: 'usualPlan',
        params: { ...params, minutes: typical.minutes, date: typical.reached.likely },
      });
    } else lines.push({ key: chosen ? 'usualChosen' : 'usualStart', params });
    lines.push({ key: 'usualReassess' });
    return lines;
  }
  if (!plan.reached) {
    if (plan.recommendation === 'routine') {
      // No daily time offered gets there within a year: a routine to keep up, not a promise.
      return [
        { key: 'routineLead', params },
        { key: chosen ? 'routineChosen' : 'routinePlan', params },
        { key: 'reassess' },
      ];
    }
    return [{ key: 'noDate', params }];
  }
  const lines: Line[] = [
    {
      key: chosen && plan.minutes !== plan.recommendedMinutes ? 'leadChosen' : 'leadEnough',
      params,
    },
    ...whenLines(plan.reached),
  ];
  if (
    plan.recommendation === 'efficient' &&
    !plan.moreTimeHelps &&
    plan.minutes >= plan.recommendedMinutes &&
    plan.minutes < LONGEST
  ) {
    lines.push({ key: 'notSooner' });
  }
  return lines;
}

/** When the 90% and 95% milestones are likely (days). */
function milestoneLines(milestones: Milestones): Line[] {
  const { held90, held95 } = milestones;
  if (held90 && held95) {
    return [{ key: 'allMilestones', params: { d90: held90.likely, d95: periodParam(held95) } }];
  }
  return held90 ? [{ key: 'allMilestone90', params: { d90: held90.likely } }] : [];
}

/**
 * An all-word plan in words (P4b): the daily time, the milestones, when all words are likely
 * complete (by month), and the faster-progress pace only when it meaningfully helps.
 */
/**
 * `provisional`: the record is too short to rely on, so no date for every word means "not
 * enough to go on yet", never "unlikely within a year".
 */
function allWordLines(plan: MemorizationPlan, chosen: boolean, provisional = false): Line[] {
  const details = plan.allWords!;
  const params = { minutes: plan.minutes, words: plan.totalWords };
  const lines: Line[] = [];
  if (details.basis === 'typical') lines.push({ key: 'allTypical' });
  if (plan.recommendation === 'routine' && plan.minutes === plan.recommendedMinutes) {
    // No daily time completes all words within a year: a routine, worked out again later.
    return [...lines, { key: 'allRoutine', params }, ...milestoneLines(details.chosen.milestones)];
  }
  lines.push({
    key: chosen && plan.minutes !== plan.recommendedMinutes ? 'allLeadChosen' : 'allLead',
    params,
  });
  lines.push(...milestoneLines(details.chosen.milestones));
  const all = details.chosen.milestones.all;
  lines.push(
    all
      ? { key: 'allWhen', params: { period: periodParam(all) } }
      : provisional
        ? { key: 'allWhenUnsure' }
        : { key: 'allWhenNone', params },
  );
  // Other words' reviews take a large part of today's time: say so (the dates include them).
  const others = plan.reviews.otherAnswersToday;
  if (others > 0 && plan.reviews.otherShareToday >= WORKLOAD_SHARE) {
    lines.push({
      key: plan.reviews.otherShareToday >= 1 ? 'allOtherReviewsFill' : 'allOtherReviews',
      params: { count: others, minutes: plan.minutes },
    });
  }
  const { faster, efficient } = details;
  if (faster && plan.minutes < faster.minutes) {
    const m = faster.milestones;
    lines.push({
      key: m.held95 && m.all ? 'allFaster' : 'allFaster90',
      params: {
        minutes: faster.minutes,
        d90: m.held90?.likely ?? '',
        d95: m.held95 ? periodParam(m.held95) : '',
        period: m.all ? periodParam(m.all) : '',
      },
    });
  } else if (!faster && efficient && plan.minutes <= efficient.minutes && all) {
    lines.push({ key: 'allNotSooner' });
  }
  return lines;
}

/** A deadline's check in words, with its reasons. */
function deadlineLines(result: PlanResult): Line[] {
  const { plan } = result;
  const check = plan.deadline;
  if (!check) return [];
  const day = check.deadline;
  if (!check.estimable) return [{ key: 'deadlineCannot', params: { date: day } }];
  if (plan.allWords && check.likelihood === 'likely') {
    return [{ key: 'allDeadlineLikely', params: { date: day, minutes: plan.minutes } }];
  }
  const params = {
    date: day,
    minutes: plan.minutes,
    words: plan.totalWords,
    targetWords: wordsForTarget(plan.target, plan.totalWords),
    realistic: check.realistic.words,
  };
  if (check.likelihood === 'likely') return [{ key: 'deadlineLikely', params }];
  const lines: Line[] = [
    { key: check.likelihood === 'possible' ? 'deadlinePossible' : 'deadlineUnlikely', params },
  ];
  if (check.beforeEarliest && plan.earliest) {
    lines.push({ key: 'deadlineTooSoon', params: { earliest: plan.earliest.likely } });
  } else if (check.reason === 'consolidation') lines.push({ key: 'deadlineSettle' });
  for (const alt of check.alternatives) {
    if (alt.kind === 'moreMinutes') {
      lines.push({ key: 'deadlineMoreMinutes', params: { minutes: alt.minutesPerDay } });
    } else if (alt.kind === 'laterDay') {
      lines.push({ key: 'deadlineLaterDay', params: { minutes: plan.minutes, day: alt.day } });
    }
  }
  // Every later day offered is checked; when none within the year is likely, it is said.
  if (!check.alternatives.some((alt) => alt.kind === 'laterDay')) {
    lines.push({ key: 'deadlineNoLaterDay' });
  }
  return lines;
}

/** What the plan offers: accept it, or adjust (each only when it can do something). */
function proposalOptions(result: PlanResult, draft: Draft, paced: boolean): ProposalOption[] {
  const { plan } = result;
  const check = plan.deadline;
  const options: ProposalOption[] = [
    { kind: 'accept', minutes: plan.minutes, deadline: draft.deadline },
  ];
  if (check) {
    if (check.estimable && check.likelihood !== 'likely') {
      for (const alt of check.alternatives) {
        if (alt.kind === 'moreMinutes') {
          options.push({ kind: 'moreMinutes', minutes: alt.minutesPerDay });
        } else if (alt.kind === 'laterDay') options.push({ kind: 'laterDay', day: alt.day });
      }
    }
    options.push({ kind: 'noDeadline' });
    return options;
  }
  if ((draft.minutes !== null || paced) && plan.minutes !== plan.recommendedMinutes) {
    options.push({ kind: 'recommended', minutes: plan.recommendedMinutes });
  }
  if (plan.minutes > SHORTEST) options.push({ kind: 'lessTime' });
  const faster = plan.allWords?.faster;
  if (plan.allWords) {
    // The faster-progress pace, only when the plan has one (most words sooner).
    if (faster && plan.minutes < faster.minutes) {
      options.push({ kind: 'moreMinutes', minutes: faster.minutes });
    }
  } else if (plan.recommendation === 'efficient' && plan.moreTimeHelps && plan.minutes < LONGEST) {
    // Sooner only when more time meaningfully helps and a time offered gets there.
    options.push({ kind: 'sooner' });
  }
  options.push({ kind: 'deadline' });
  return options;
}

/** Earlier by enough to matter: at least a day, and a share of the time it takes. */
export function meaningfullySooner(today: DayKey, other: DayRange | null, mine: DayRange | null) {
  if (!other) return false;
  if (!mine) return true;
  const gain = daysBetween(other.likely, mine.likely);
  return gain >= Math.max(1, Math.ceil(NEAR_SHARE * Math.max(0, daysBetween(today, mine.likely))));
}

/** How a change moved the date (when both plans have one). */
function moveLines(previous: PlanResult | null, result: PlanResult): Line[] {
  const before = previous?.plan.reached;
  const after = result.plan.reached;
  if (!before || !after || previous!.plan.deadline || result.plan.deadline) return [];
  const days = daysBetween(before.likely, after.likely);
  if (days === 0) return [{ key: 'movedNone' }];
  return [{ key: days > 0 ? 'movedLater' : 'movedSooner', params: { count: Math.abs(days) } }];
}

// ---- The conversation -----------------------------------------------------------------------

/**
 * The coach speaks. What it says in one turn is one message: an acknowledgement waiting for its
 * plan ("10 min a day…") and the plan that follows join the same bubble.
 */
function say(state: ConversationState, lines: Line[], ask: Ask | null): ConversationState {
  if (lines.length === 0 && ask === null) return state;
  const last = state.entries[state.entries.length - 1];
  if (last?.from === 'coach' && last.ask === null) {
    return {
      ...state,
      entries: [...state.entries.slice(0, -1), { ...last, lines: [...last.lines, ...lines], ask }],
    };
  }
  return {
    ...state,
    entries: [...state.entries, { id: state.nextId, from: 'coach', lines, ask }],
    nextId: state.nextId + 1,
  };
}

function heard(state: ConversationState, said: Said): ConversationState {
  return {
    ...state,
    entries: [...state.entries, { id: state.nextId, from: 'learner', said }],
    nextId: state.nextId + 1,
  };
}

/** The learner's entry just heard: the turn a message's moves came from. */
function lastTurn(state: ConversationState): number | null {
  const last = state.entries[state.entries.length - 1];
  return last?.from === 'learner' ? last.id : null;
}

/** A message's moves applied to the ledger (M4.1); the draft follows it. */
function decide(state: ConversationState, moves: readonly Move[]): ConversationState {
  const ledger = applyMoves(state.ledger, moves, lastTurn(state));
  return { ...state, ledger, draft: valuesOf(ledger) };
}

/** A learner's values (typed or tapped) as moves; undefined: not given. */
function learnerSets(values: Partial<Values>, certainty: 'firm' | 'hedged' = 'firm'): Move[] {
  const moves: Move[] = [];
  const base = { kind: 'set', certainty, origin: 'learner' } as const;
  if (values.minutes !== undefined) moves.push({ ...base, slot: 'minutes', value: values.minutes });
  if (values.deadline !== undefined) {
    moves.push({ ...base, slot: 'deadline', value: values.deadline });
  }
  if (values.reminders !== undefined) {
    moves.push({ ...base, slot: 'reminders', value: values.reminders });
  }
  if (values.limit !== undefined) moves.push({ ...base, slot: 'limit', value: values.limit });
  return moves;
}

const typedOr = (text: string | undefined, said: Said): Said =>
  text ? { kind: 'text', text } : said;

/** The AI's words, when it wrote any, open the coach's next message. */
const replyLines = (notes: Notes): Line[] =>
  notes.reply ? [{ key: 'aiReply', params: { text: notes.reply } }] : [];

/** Waits for the plans (and explanation) `then` needs; goes on at once if they are known. */
function workOut(
  state: ConversationState,
  requests: PlanRequest[],
  explain: PlanRequest | null,
  then: Then,
  working: Line,
): ConversationState {
  return settle({ ...state, pending: { requests, explain, then, working } });
}

/** Goes on once everything pending is known. */
function settle(state: ConversationState): ConversationState {
  const { pending } = state;
  if (!pending) return state;
  const keys = pending.requests.map(requestKey);
  if (keys.some((k) => state.failed.includes(k))) {
    return say({ ...state, pending: null }, [{ key: 'failed' }], { kind: 'retry' });
  }
  if (keys.some((k) => !(k in state.plans))) return state;
  if (pending.explain && !(requestKey(pending.explain) in state.explanations)) return state;
  return resolve({ ...state, pending: null }, pending);
}

/** The draft's plan, with options: the proposal (or the plan card once accepted). */
function offerPlan(state: ConversationState, lead: Line[]): ConversationState {
  const result = currentPlan(state)!;
  const options = proposalOptions(result, state.draft, pacedMinutes(state) !== null);
  // A deadline that isn't likely gets its alternatives, even after the plan was accepted.
  const needsChoice =
    result.plan.deadline?.estimable === true && result.plan.deadline.likelihood !== 'likely';
  if (state.stage === 'reviewing' && !needsChoice) {
    return say(state, [...lead, { key: 'cardUpdated' }], { kind: 'card' });
  }
  return say({ ...state, stage: 'proposing' }, lead, { kind: 'proposal', options });
}

/** A one-off note, said once per conversation. */
function once(state: ConversationState, note: string, line: Line): [ConversationState, Line[]] {
  if (state.told.includes(note)) return [state, []];
  return [{ ...state, told: [...state.told, note] }, [line]];
}

/**
 * Before a plan is offered (M4.3): the coach's pace for the decisions in effect (pace.ts), from
 * the engine's plan for the request as decided. Plans it needs first (the request as decided, a
 * plan at the learner's limit, the plan at the chosen pace) are worked out, then this runs again.
 */
function withPace(
  state: ConversationState,
  pending: Pending,
): { state: ConversationState; wait: boolean } {
  if (state.draft.minutes !== null) return { state, wait: false };
  const base = requestOf(state.draft)!;
  const again = (next: ConversationState, request: PlanRequest) => ({
    state: workOut(next, [request], null, pending.then, pending.working),
    wait: true,
  });
  const result = state.plans[requestKey(base)];
  if (!result) return again(state, base);
  const at = (minutes: number) => state.plans[requestKey({ ...base, minutes })]?.plan ?? null;
  const step = choosePace(state.today, state.ledger, result.plan, at);
  if (step.kind === 'check') return again(state, { ...base, minutes: step.minutes });
  const next: ConversationState = {
    ...state,
    pace: step.kind === 'pace' ? { inputs: paceInputs(state), pace: step.pace } : null,
  };
  const request = planRequest(next)!;
  return requestKey(request) in next.plans ? { state: next, wait: false } : again(next, request);
}

/** Why the coach planned at its pace, in words (nothing when it is the engine's own choice). */
function paceLines(pace: Pace | null): Line[] {
  if (!pace) return [];
  const { recommended } = pace;
  const faster = pace.faster ?? 0;
  const limit = pace.limit ?? 0;
  switch (pace.reason) {
    case 'faster':
      return [{ key: 'paceFaster', params: { minutes: faster, recommended } }];
    case 'fasterWithinLimit':
      return [{ key: 'paceFasterWithinLimit', params: { faster, limit } }];
    case 'notFasterWithinLimit':
      return [{ key: 'paceNotFasterWithinLimit', params: { faster, limit, recommended } }];
    case 'limit':
      return [{ key: 'paceLimit', params: { recommended, limit } }];
  }
}

/** A new plan, offered: its lines, why the coach chose its pace, and the options. */
function offerPlanned(
  state: ConversationState,
  then: Extract<Then, { kind: 'plan' }>,
): ConversationState {
  const plan = currentPlan(state)!;
  const chosen = state.draft.minutes !== null || pacedMinutes(state) !== null;
  let lines: Line[];
  if (state.draft.deadline) {
    lines = deadlineLines(plan);
  } else if (
    then.change === 'minutes' &&
    !plan.plan.allWords &&
    then.previous?.plan.reached &&
    plan.plan.reached
  ) {
    // Less (or more) time, the same words: how far the date moves.
    lines = [...whenLines(plan.plan.reached), ...moveLines(then.previous, plan)];
  } else lines = planLines(state, plan, chosen);
  let next = state;
  if (
    plan.confidence === 'provisional' &&
    plan.plan.recommendation !== 'usualLearner' &&
    plan.plan.allWords?.basis !== 'typical'
  ) {
    const [after, note] = once(state, 'provisional', { key: 'provisional' });
    next = after;
    lines = [...lines, ...note];
  }
  return offerPlan(next, [...paceLines(paceOf(state)), ...lines]);
}

function resolve(state: ConversationState, pending: Pending): ConversationState {
  const { then } = pending;
  const result = currentPlan(state);
  switch (then.kind) {
    case 'plan': {
      const paced = withPace(state, pending);
      return paced.wait ? paced.state : offerPlanned(paced.state, then);
    }
    case 'times': {
      const plan = result!;
      const mine = plan.plan.reached;
      // The current time's own dates (not reconciled upward): a gain is claimed only when
      // the other time's shown dates beat what this time's simulation itself says.
      const chosenPace = plan.plan.allWords?.chosen;
      const mineAll = chosenPace?.simulated ?? chosenPace?.milestones;
      const options = timeOptions(state, then.direction, then.minutes).filter(
        (o) =>
          then.direction !== 'more' ||
          (mineAll && o.milestones
            ? meaningfullyFaster(state.today, mineAll, o.milestones)
            : meaningfullySooner(state.today, o.reached, mine)),
      );
      if (options.length === 0) {
        const key = then.direction === 'less' ? 'lessNone' : 'notSooner';
        return offerPlan(state, [{ key, params: { minutes: plan.plan.minutes } }]);
      }
      const intro =
        then.direction === 'less'
          ? 'lessIntro'
          : then.direction === 'more'
            ? 'moreIntro'
            : 'anyIntro';
      return say(state, [{ key: intro, params: { words: plan.plan.totalWords } }], {
        kind: 'times',
        options,
        current: plan.plan.minutes,
      });
    }
    case 'why': {
      const explanation = state.explanations[requestKey(pending.explain!)];
      return offerPlan(state, whyLines(explanation, result!));
    }
    case 'whatIf': {
      const request = requestOf(then.draft)!;
      const preview = state.plans[requestKey(request)];
      const lines: Line[] = then.clarify ? [{ key: 'whatIfClarify' }] : [];
      lines.push(
        ...(then.draft.deadline ? deadlineLines(preview) : planLines(state, preview, true)),
        { key: 'whatIfAsk' },
      );
      return say(state, lines, { kind: 'whatIf', draft: then.draft, resume: then.resume });
    }
    case 'finish': {
      const plan = result!;
      const lines = plan.plan.deadline
        ? deadlineLines(plan)
        : plan.plan.allWords
          ? allWordLines(plan.plan, state.draft.minutes !== null, plan.confidence === 'provisional')
          : plan.plan.reached
            ? [
                {
                  key: 'topicFinish',
                  params: {
                    minutes: plan.plan.minutes,
                    targetWords: wordsForTarget(plan.plan.target, plan.plan.totalWords),
                  },
                },
                ...whenLines(plan.plan.reached),
              ]
            : planLines(state, plan, state.draft.minutes !== null);
      return say(state, lines, then.resume);
    }
  }
}

/** The daily times to compare, each with its date (their plans are known by now). */
function timeOptions(
  state: ConversationState,
  direction: 'less' | 'more' | 'any',
  chosen?: number[],
): TimeOption[] {
  return timeRequests(state, direction, chosen).map((request) => {
    const { plan } = state.plans[requestKey(request)];
    return {
      minutes: request.minutes!,
      reached: plan.reached,
      ...(plan.allWords ? { milestones: plan.allWords.chosen.milestones } : {}),
    };
  });
}

/** The daily times to list: `chosen` (times the learner compared), else the app's own. */
function timeRequests(
  state: ConversationState,
  direction: 'less' | 'more' | 'any',
  chosen?: number[],
) {
  const current = currentPlan(state)!.plan.minutes;
  const minutes = (chosen ? [...new Set(chosen)].sort((a, b) => a - b) : PLAN_MINUTES).filter(
    (m) =>
      direction === 'less' ? m < current : direction === 'more' ? m > current : m !== current,
  );
  // The nearest first: they are worked out in this order.
  const ordered = direction === 'less' ? [...minutes].reverse() : minutes;
  return ordered.map((m) => ({ ...requestOf(state.draft)!, minutes: m }));
}

/** Why more time wouldn't make it much sooner, from the explanation (most first). */
function whyLines(explanation: PlanExplanation, result: PlanResult): Line[] {
  const lines: Line[] = [];
  // Reviews of the rest of the library, told apart from the plan's own words.
  const others = result.plan.reviews.otherAnswersToday;
  for (const limit of explanation.limits.slice(0, 2)) {
    if (limit === 'time') continue;
    if (limit === 'workload') {
      lines.push(
        others > 0
          ? { key: 'whyWorkloadToday', params: { count: others } }
          : { key: 'whyWorkload' },
      );
      continue;
    }
    lines.push({
      key:
        limit === 'consolidation'
          ? 'whyConsolidation'
          : limit === 'recall'
            ? 'whyRecall'
            : 'whyConfidence',
    });
  }
  if (lines.length === 0) lines.push({ key: 'whyConsolidation' });
  lines.unshift({ key: 'notSooner' });
  const sooner = explanation.reviewSooner;
  if (sooner?.reached) {
    lines.push({
      key: 'reviewSooner',
      params: { minutes: sooner.minutes, date: sooner.reached.likely },
    });
  }
  return lines;
}

/** Changes the draft and works out its plan; the coach answers once it is known. */
function change(
  state: ConversationState,
  decided: ConversationState,
  kind: Change,
  ack: Line[],
): ConversationState {
  const previous = currentPlan(state);
  const { draft } = decided;
  const moved: ConversationState = { ...decided, past: [...state.past, state.ledger] };
  const acknowledged = say(moved, [...ack, ...limitLines(state.draft, draft)], null);
  const request = requestOf(draft)!;
  const working: Line =
    kind === 'deadline'
      ? { key: 'workingDeadline', params: { date: draft.deadline! } }
      : kind === 'minutes'
        ? { key: 'workingMinutes', params: { minutes: draft.minutes! } }
        : { key: 'workingPlan' };
  return workOut(acknowledged, [request], null, { kind: 'plan', change: kind, previous }, working);
}

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A limit set, taken back or replaced (M4.3), in words: a limit never changes or goes without
 * the coach saying so.
 */
function limitLines(before: Draft, after: Draft): Line[] {
  if (after.limit === before.limit) return [];
  if (after.limit !== null) {
    const lines: Line[] = [{ key: 'ackLimit', params: { limit: after.limit } }];
    if (before.minutes !== null && after.minutes === null && before.minutes > after.limit) {
      lines.push({
        key: 'limitOverMinutes',
        params: { minutes: before.minutes, limit: after.limit },
      });
    }
    return lines;
  }
  if (before.limit !== null && after.minutes !== null && after.minutes > before.limit) {
    return [{ key: 'limitDropped', params: { limit: before.limit } }];
  }
  return [{ key: 'ackNoLimit' }];
}

/** What the coach says on a change, before the plan is worked out (the learner knows it heard). */
function ackOf(state: ConversationState, draft: Draft): { kind: Change; lines: Line[] } {
  const before = state.draft;
  // Only the limit changed (a suggested limit confirmed): the limit's lines say it.
  if (
    draft.minutes === before.minutes &&
    draft.deadline === before.deadline &&
    draft.limit !== before.limit
  ) {
    return { kind: 'pace', lines: [] };
  }
  // The time went back to the coach because of a lower limit: the limit's lines say it.
  if (
    draft.minutes === null &&
    before.minutes !== null &&
    draft.limit !== null &&
    before.minutes > draft.limit &&
    draft.deadline === before.deadline
  ) {
    return { kind: 'pace', lines: [] };
  }
  const words = state.selection?.words ?? 0;
  if (draft.deadline !== before.deadline) {
    return draft.deadline
      ? { kind: 'deadline', lines: [{ key: 'ackDeadline', params: { date: draft.deadline } }] }
      : { kind: 'noDeadline', lines: [{ key: 'ackNoDeadline' }] };
  }
  if (draft.minutes === null) return { kind: 'recommended', lines: [{ key: 'ackRecommended' }] };
  return {
    kind: 'minutes',
    lines: [{ key: 'ackMinutes', params: { minutes: draft.minutes, words } }],
  };
}

/**
 * A change from a tap or typed values: acknowledged, then its plan. The moves are kept in the
 * ledger even when the values stay the same (who decided may have changed).
 */
function applyDraft(
  state: ConversationState,
  moves: readonly Move[],
  notes: Notes = {},
): ConversationState {
  const decided = decide(state, moves);
  if (sameDraft(decided.draft, state.draft)) {
    return say(decided, [...replyLines(notes), { key: 'alreadySo' }], currentAsk(state));
  }
  const { kind, lines } = ackOf(state, decided.draft);
  return change(state, decided, kind, [...replyLines(notes), ...lines]);
}

/** Reminders: no plan to work out; then the plan card once the plan was accepted. */
function setReminders(state: ConversationState, times: string[], notes: Notes): ConversationState {
  return sayReminders(state, decide(state, learnerSets({ reminders: times })), times, notes);
}

/** Reminder times decided (`next`): said, then the plan card once the plan was accepted. */
function sayReminders(
  state: ConversationState,
  next: ConversationState,
  times: string[],
  notes: Notes,
  lead: Line[] = [],
): ConversationState {
  const ack: Line =
    times.length > 0
      ? { key: 'ackReminders', params: { times: times.join(', ') } }
      : { key: 'ackNoReminders' };
  const lines = [...replyLines(notes), ...lead, ack];
  if (state.stage === 'reviewing')
    return say(next, [...lines, { key: 'cardReady' }], { kind: 'card' });
  return say(next, lines, resumeAsk(state));
}

/** The latest ask before a detour (a question, a what-if): offered again after it. */
function resumeAsk(state: ConversationState): Ask | null {
  for (let i = state.entries.length - 1; i >= 0; i--) {
    const entry = state.entries[i];
    if (entry.from === 'coach' && entry.ask) {
      const { ask } = entry;
      if (ask.kind === 'whatIf') return ask.resume;
      if (ask.kind === 'restart') return ask.resume;
      return ask;
    }
  }
  return null;
}

/**
 * The plan accepted as proposed: the coach's choices become confirmed (as the coach's); then
 * reminders, asked once and only while nobody decided them, or the plan card.
 */
function acceptPlan(said: ConversationState, plan: PlanResult): ConversationState {
  const { deadline } = said.draft;
  const accepted = decide({ ...said, stage: 'reviewing' as const }, [{ kind: 'acceptPlan' }]);
  const ack: Line = deadline
    ? { key: 'acceptedDeadline', params: { minutes: plan.plan.minutes, date: deadline } }
    : { key: 'accepted', params: { minutes: plan.plan.minutes } };
  if (isOpen(accepted.ledger, 'reminders')) {
    return say(accepted, [ack, { key: 'askReminders' }], { kind: 'reminders' });
  }
  return say(accepted, [ack, { key: 'cardReady' }], { kind: 'card' });
}

/** Other daily times, each with its date; sooner when more time doesn't help: why not. */
function listTimes(
  said: ConversationState,
  plan: PlanResult,
  direction: 'less' | 'more' | 'any',
  notes: Notes,
  chosen?: number[],
): ConversationState {
  if (
    direction === 'more' &&
    !(plan.plan.recommendation === 'efficient' && plan.plan.moreTimeHelps)
  ) {
    const request = planRequest(said)!;
    if (plan.plan.recommendation !== 'efficient') {
      return offerPlan(said, [...replyLines(notes), { key: 'soonerUnknown' }]);
    }
    return workOut(said, [request], request, { kind: 'why' }, { key: 'workingWhy' });
  }
  const withReply = notes.reply ? say(said, replyLines(notes), null) : said;
  return workOut(
    withReply,
    [planRequest(said)!, ...timeRequests(said, direction, chosen)],
    null,
    { kind: 'times', direction, ...(chosen ? { minutes: chosen } : {}) },
    { key: 'workingTimes' },
  );
}

/**
 * What values would mean, without deciding: they wait as suggestions (replacing any earlier
 * ones), previewed by the engine, applied only with "Change it".
 */
function preview(
  said: ConversationState,
  values: { minutes?: number | null; deadline?: DayKey | null },
  clarify: boolean,
  notes: Notes,
): ConversationState {
  const suggested = decide(said, [{ kind: 'reject' }, ...learnerSets(values, 'hedged')]);
  const draft = previewValues(suggested.ledger);
  const resume = resumeAsk(said);
  if (!resume || !draft.placeIds) return say(said, [{ key: 'notUnderstood' }], resume);
  if (sameDraft(draft, said.draft)) {
    // Nothing to ask about: no suggestion is left waiting for a yes it was never offered.
    const kept = decide(said, [{ kind: 'reject' }]);
    return say(kept, [...replyLines(notes), { key: 'whatIfSame' }], resume);
  }
  const withReply = notes.reply ? say(suggested, replyLines(notes), null) : suggested;
  return workOut(
    withReply,
    [requestOf(draft)!],
    null,
    { kind: 'whatIf', draft, resume, clarify },
    draft.deadline !== said.draft.deadline && draft.deadline
      ? { key: 'workingDeadline', params: { date: draft.deadline } }
      : draft.minutes !== null
        ? { key: 'workingMinutes', params: { minutes: draft.minutes } }
        : { key: 'workingPlan' },
  );
}

/** A question about learning or the plan: the app's own answer, then what was asked before. */
function answerTopic(said: ConversationState, topic: CoachTopic, notes: Notes): ConversationState {
  const resume = resumeAsk(said);
  const lines = replyLines(notes);
  const plan = currentPlan(said);
  if (topic === 'finish' && plan && resume) {
    // "When will I be done?": the plan's own dates (nothing new to work out).
    const withReply = lines.length > 0 ? say(said, lines, null) : said;
    return resolve(withReply, {
      requests: [],
      explain: null,
      then: { kind: 'finish', resume },
      working: { key: 'workingPlan' },
    });
  }
  return say(said, [...lines, ...topicLines(said, topic, plan)], resume);
}

/** The previous decisions again (as they were, with who made them). */
function goBack(said: ConversationState, notes: Notes): ConversationState {
  const previous = said.past[said.past.length - 1];
  if (!previous?.places.value) {
    return say(said, [...replyLines(notes), { key: 'backNothing' }], resumeAsk(said));
  }
  const past = said.past.slice(0, -1);
  const moved = { ...said, ledger: previous, draft: valuesOf(previous), past };
  const acknowledged = say(moved, [...replyLines(notes), { key: 'ackBack' }], null);
  return workOut(
    acknowledged,
    [requestOf(moved.draft)!],
    null,
    { kind: 'plan', change: 'back', previous: currentPlan(said) },
    { key: 'workingPlan' },
  );
}

/** "Start over?", confirmed with a tap. */
function askRestart(said: ConversationState, notes: Notes): ConversationState {
  return say(said, [...replyLines(notes), { key: 'restartConfirm' }], {
    kind: 'restart',
    resume: resumeAsk(said),
  });
}

/** Moves that change the ledger (the rest are answered without changing anything). */
const CHANGES: ReadonlySet<Understood['kind']> = new Set([
  'set',
  'clear',
  'delegate',
  'takeRecommendation',
  'preference',
]);

/**
 * A typed message's moves (M4.2), applied coherently: waiting suggestions are confirmed, turned
 * down, or (anything else) dropped as no longer relevant; every change to the plan is applied
 * together, in the learner's order (a correction's last value wins), and the plan is worked out
 * once. When nothing in the plan changed, the first of the other moves decides the answer: a
 * what-if preview, a comparison of daily times, other times for dissatisfaction, the app's
 * answer to a question. Nothing here invents a value: the moves carry only what was understood.
 */
function understood(
  said: ConversationState,
  moves: readonly Understood[],
  notes: Notes,
): ConversationState {
  const waiting = Object.keys(said.ledger.suggestions).length > 0;
  const confirms = moves.some((m) => m.kind === 'confirm');
  const base = waiting && !confirms ? decide(said, [{ kind: 'reject' }]) : said;
  const changes: Move[] = [
    ...(waiting && confirms ? [{ kind: 'confirm' } as const] : []),
    ...moves.filter((m): m is Move => CHANGES.has(m.kind)),
  ];
  const decided = decide(base, changes);
  if (
    decided.draft.minutes !== base.draft.minutes ||
    decided.draft.deadline !== base.draft.deadline
  ) {
    const { kind, lines } = ackOf(base, decided.draft);
    // A question asked with the change gets the app's own answer too; the plan's own numbers
    // (the daily time, when the words are memorized) come with the new plan itself.
    const answers = moves.flatMap((m) =>
      m.kind === 'question' && m.topic !== 'workload' && m.topic !== 'finish'
        ? topicLines(base, m.topic, null)
        : [],
    );
    return change(base, decided, kind, [...replyLines(notes), ...lines, ...answers]);
  }
  // A limit or a said wish to go faster: the plan is worked out again at the coach's pace.
  const limitChanged = decided.draft.limit !== base.draft.limit;
  if (limitChanged || saidSooner(decided.ledger) !== saidSooner(base.ledger)) {
    return change(base, decided, 'pace', [
      ...replyLines(notes),
      // One acknowledgement: the AI's reaction, or "Got it." when there is none.
      ...(limitChanged || notes.reply ? [] : [{ key: 'noted' }]),
    ]);
  }
  const times = decided.draft.reminderTimes;
  if (times && JSON.stringify(times) !== JSON.stringify(base.draft.reminderTimes)) {
    // Left to the coach rather than given: said as such (the coach's choice is none).
    const given = moves.some(
      (m) => (m.kind === 'set' || m.kind === 'clear') && m.slot === 'reminders',
    );
    return sayReminders(base, decided, times, notes, given ? [] : [{ key: 'ackDelegated' }]);
  }
  // A doubtful value ("20ぐらいかな"), with nothing else changed: shown, then asked about.
  const unsure = decided.ledger.suggestions;
  if (!confirms && (unsure.minutes || unsure.deadline)) {
    const values = {
      ...(unsure.minutes ? { minutes: unsure.minutes.value } : {}),
      ...(unsure.deadline ? { deadline: unsure.deadline.value } : {}),
    };
    return preview(decided, values, true, notes);
  }
  // A doubtful limit ("20分以上は無理かな"): asked, even when the plan already fits within it
  // (a plan that meets a limit doesn't make the limit the learner's).
  const resume = resumeAsk(said);
  if (!confirms && unsure.limit && unsure.limit.value !== null && resume) {
    return say(
      decided,
      [...replyLines(notes), { key: 'limitAsk', params: { limit: unsure.limit.value } }],
      { kind: 'whatIf', draft: previewValues(decided.ledger), resume },
    );
  }
  const asked = resumeAsk(said);
  const plan = currentPlan(decided);
  for (const move of moves) {
    switch (move.kind) {
      case 'confirm':
        if (!waiting && asked?.kind === 'proposal' && plan) return acceptPlan(decided, plan);
        break;
      case 'reject':
        if (waiting) return say(decided, [...replyLines(notes), { key: 'whatIfKept' }], asked);
        if (asked?.kind === 'proposal' && plan) return listTimes(decided, plan, 'any', notes);
        break;
      case 'hypothetical': {
        const values = Object.assign(
          {},
          ...moves.flatMap((m) => (m.kind === 'hypothetical' ? [m.values] : [])),
        ) as Partial<Values>;
        return preview(
          decided,
          { minutes: values.minutes, deadline: values.deadline },
          false,
          notes,
        );
      }
      case 'compare': {
        const compared = move.values.flatMap((v) =>
          typeof v.minutes === 'number' ? [v.minutes] : [],
        );
        if (plan && compared.some((m) => m !== plan.plan.minutes)) {
          return listTimes(decided, plan, 'any', notes, compared);
        }
        const day = move.values.find((v) => v.deadline !== undefined);
        if (day) return preview(decided, { deadline: day.deadline }, false, notes);
        break;
      }
      case 'dissatisfied':
        if (plan) {
          const direction = move.about === 'time' ? 'less' : move.about === 'date' ? 'more' : 'any';
          return listTimes(decided, plan, direction, notes);
        }
        break;
      case 'question':
        return answerTopic(decided, move.topic, notes);
      case 'changeWords':
        return say(decided, [...replyLines(notes), { key: 'notReadFolders' }], asked);
      case 'back':
        return goBack(decided, notes);
      case 'restart':
        return askRestart(decided, notes);
      default:
        break;
    }
  }
  if (moves.every((m) => m.kind === 'unclear')) {
    return say(decided, [{ key: 'notUnderstood' }], asked);
  }
  // Only who decided changed (a value the plan already has, a delegation of the coach's own
  // choice), a preference, or small talk: acknowledged, and the conversation goes on.
  const restated = changes.some((m) => m.kind !== 'preference');
  const delegated = changes.some((m) => m.kind === 'delegate');
  const lines: Line[] = restated
    ? [...replyLines(notes), { key: delegated ? 'ackDelegated' : 'alreadySo' }]
    : notes.reply
      ? replyLines(notes)
      : [{ key: 'noted' }];
  return say(decided, [...lines, ...shortWhy(decided, changes, restated)], asked);
}

/**
 * A wish for short sessions while the plan is the recommendation and the engine's shortest time
 * that completes all words in about the same period (`allWords.efficient`): more daily time
 * wouldn't make all-word completion meaningfully sooner. Only about all words: faster progress
 * on most words is the plan's own line (`allFaster`). Said by the app, never left to the AI.
 */
function shortWhy(state: ConversationState, changes: readonly Move[], restated: boolean): Line[] {
  if (restated || state.draft.minutes !== null) return [];
  const short = changes.some(
    (m) => m.kind === 'preference' && m.preference === 'prefersShortSessions',
  );
  const plan = currentPlan(state)?.plan;
  const details = plan?.allWords;
  if (!short || !plan || !details?.efficient || !details.chosen.milestones.all) return [];
  if (plan.minutes !== plan.recommendedMinutes || plan.minutes !== details.efficient.minutes) {
    return [];
  }
  return [{ key: 'shortAlready', params: { minutes: plan.minutes } }];
}

export function converse(
  state: ConversationState,
  event: Event,
  notes: Notes = {},
): ConversationState {
  // v5's preferences don't say whether the learner stated them: kept as inferred (they shape
  // what is offered, never a rule), from the message about to be heard.
  const remembered: ConversationState = notes.remember?.length
    ? {
        ...state,
        ledger: applyMoves(
          state.ledger,
          notes.remember.map((preference) => ({
            kind: 'preference',
            preference,
            origin: 'inferred',
          })),
          state.nextId,
        ),
      }
    : state;
  const next = step(remembered, event, notes);
  // The engine's answers keep a turn waiting to be voiced; anything the learner does ends it.
  if (ENGINE_EVENTS.has(event.type) || event.type === 'voiced') return next;
  if (event.type === 'understood') {
    const turn = [...next.entries].reverse().find((e) => e.from === 'learner');
    return {
      ...next,
      voice: turn ? { turn: turn.id, text: event.text, moves: event.moves } : null,
    };
  }
  return next.voice ? { ...next, voice: null } : next;
}

const ENGINE_EVENTS: ReadonlySet<Event['type']> = new Set(['planned', 'explained', 'planFailed']);

function step(state: ConversationState, event: Event, notes: Notes): ConversationState {
  switch (event.type) {
    case 'start':
      return event.cards === 0
        ? say(state, [{ key: 'greetEmpty' }], { kind: 'addCards' })
        : say(state, [{ key: 'greet' }], { kind: 'places' });

    case 'places': {
      const { selection } = event;
      const listened = heard(state, { kind: 'places', placeIds: event.placeIds });
      const started = selection.words - selection.notStarted;
      const ack: Line = {
        key:
          started === 0
            ? 'ackWordsNew'
            : selection.notStarted === 0
              ? 'ackWordsStudied'
              : 'ackWordsMixed',
        params: { name: selection.name, count: selection.words, started },
      };
      const decided = decide({ ...listened, selection, stage: 'proposing' }, [
        { kind: 'places', placeIds: event.placeIds },
      ]);
      const next = say(decided, [ack], null);
      return workOut(
        next,
        [requestOf(decided.draft)!],
        null,
        { kind: 'plan', change: 'first', previous: null },
        { key: 'workingPlan' },
      );
    }

    case 'accept': {
      const plan = currentPlan(state);
      if (!plan) return state;
      const said = heard(state, {
        kind: 'accept',
        minutes: plan.plan.minutes,
        deadline: state.draft.deadline,
      });
      return acceptPlan(said, plan);
    }

    case 'recommended': {
      const said = heard(state, typedOr(event.text, { kind: 'choice', choice: 'recommended' }));
      // Typed ("you decide"): delegated; tapped ("Your recommendation"): the coach's, taken.
      const recommended = currentPlan(state)?.plan.recommendedMinutes;
      // Tapped while the coach plans at another pace (M4.3): the learner picks that time.
      if (!event.text && pacedMinutes(state) !== null && recommended !== undefined) {
        return applyDraft(said, learnerSets({ minutes: recommended }), notes);
      }
      const move: Move = event.text
        ? { kind: 'delegate', slots: ['minutes'] }
        : { kind: 'takeRecommendation', slot: 'minutes' };
      return applyDraft(said, [move], notes);
    }

    case 'minutes': {
      const said = heard(state, typedOr(event.text, { kind: 'minutes', minutes: event.minutes }));
      // The plan's own time, tapped: the recommendation (as if never changed).
      const plan = currentPlan(state);
      // The recommended time tapped while following the recommendation: still the coach's.
      const move: Move =
        state.draft.minutes === null &&
        pacedMinutes(state) === null &&
        plan?.plan.recommendedMinutes === event.minutes
          ? { kind: 'takeRecommendation', slot: 'minutes' }
          : learnerSets({ minutes: event.minutes })[0];
      return applyDraft(said, [move], notes);
    }

    case 'deadline': {
      const said = heard(state, typedOr(event.text, { kind: 'deadline', day: event.day }));
      return applyDraft(said, learnerSets({ deadline: event.day }), notes);
    }

    case 'noDeadline': {
      const said = heard(state, typedOr(event.text, { kind: 'choice', choice: 'noDeadline' }));
      const moves = learnerSets({ deadline: null });
      if (state.draft.deadline === null) {
        return say(
          decide(said, moves),
          [...replyLines(notes), { key: 'noDeadlineAlready' }],
          resumeAsk(state),
        );
      }
      return applyDraft(said, moves, notes);
    }

    case 'values': {
      const said = heard(state, { kind: 'text', text: event.text });
      // "No limit" (minutes null): the plan's own recommendation (the coach always plans with
      // a daily time, so the plan knows how much fits a day).
      const values = learnerSets({ minutes: event.minutes, deadline: event.deadline });
      const decided = decide(said, values);
      if (sameDraft(decided.draft, said.draft) && event.reminderTimes !== undefined) {
        return setReminders(decided, event.reminderTimes, notes);
      }
      // Reminder times typed with other values: kept, said with the plan's change.
      const times = decide(said, learnerSets({ reminders: event.reminderTimes }));
      return applyDraft(times, values, notes);
    }

    case 'lessTime':
    case 'sooner':
    case 'changeTime': {
      const plan = currentPlan(state);
      if (!plan) return state;
      const choice = event.type;
      const said = heard(
        state,
        typedOr('text' in event ? event.text : undefined, { kind: 'choice', choice }),
      );
      const direction = choice === 'lessTime' ? 'less' : choice === 'sooner' ? 'more' : 'any';
      return listTimes(said, plan, direction, notes);
    }

    case 'askDeadline': {
      const said = heard(state, typedOr(event.text, { kind: 'choice', choice: 'deadline' }));
      return say(said, [...replyLines(notes), { key: 'askDeadline' }], { kind: 'deadline' });
    }

    case 'askReminders': {
      const said = heard(state, typedOr(event.text, { kind: 'choice', choice: 'changeReminders' }));
      return say(said, [...replyLines(notes), { key: 'askRemindersAgain' }], { kind: 'reminders' });
    }

    case 'reminders': {
      const said = heard(state, typedOr(event.text, { kind: 'reminders', times: event.times }));
      return setReminders(said, event.times, notes);
    }

    case 'planned': {
      const plans = { ...state.plans, [requestKey(event.request)]: event.result };
      return settle({ ...state, plans });
    }

    case 'explained': {
      const explanations = {
        ...state.explanations,
        [requestKey(event.request)]: event.explanation,
      };
      return settle({ ...state, explanations });
    }

    case 'planFailed':
      return settle({ ...state, failed: [...state.failed, requestKey(event.request)] });

    case 'retry': {
      const said = heard(state, { kind: 'choice', choice: 'retry' });
      const request = requestOf(state.draft);
      if (!request) return state;
      return workOut(
        { ...said, failed: [] },
        [request],
        null,
        { kind: 'plan', change: 'first', previous: null },
        { key: 'workingPlan' },
      );
    }

    case 'whatIf': {
      const said = heard(state, { kind: 'text', text: event.text });
      return preview(
        said,
        { minutes: event.minutes, deadline: event.deadline },
        event.clarify,
        notes,
      );
    }

    case 'whatIfYes': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'whatIf') return state;
      const said = heard(state, { kind: 'choice', choice: 'whatIfYes' });
      return applyDraft(said, [{ kind: 'confirm' }]);
    }

    case 'whatIfNo': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'whatIf') return state;
      const said = heard(state, { kind: 'choice', choice: 'whatIfNo' });
      return say(decide(said, [{ kind: 'reject' }]), [{ key: 'whatIfKept' }], ask.resume);
    }

    case 'question':
      return answerTopic(heard(state, { kind: 'text', text: event.text }), event.topic, notes);

    case 'voiced': {
      const entry = voiceTarget(state);
      if (!entry || entry.id !== event.entryId) return state;
      if (event.text === null) return { ...state, voice: null };
      // The reaction opens the answer; the app's own lines follow as they were.
      const voiced: Line = { key: 'aiSaid', params: { text: event.text } };
      const lines = [voiced, ...entry.lines.filter((l) => !SPOKEN.has(l.key))];
      return {
        ...state,
        entries: [...state.entries.slice(0, -1), { ...entry, lines }],
        voice: null,
      };
    }

    case 'back':
      return goBack(heard(state, { kind: 'text', text: event.text }), notes);

    case 'restartAsk':
      return askRestart(
        event.text ? heard(state, { kind: 'text', text: event.text }) : state,
        notes,
      );

    case 'restart': {
      const fresh = initialState(state.today, state.retention);
      // The plans worked out stay (the same words give the same plans).
      const kept = {
        ...fresh,
        plans: state.plans,
        explanations: state.explanations,
        nextId: state.nextId,
      };
      const said = heard(kept, { kind: 'choice', choice: 'restartYes' });
      return say(said, [{ key: 'restarted' }], { kind: 'places' });
    }

    case 'restartCancel': {
      const ask = currentAsk(state);
      if (ask?.kind !== 'restart') return state;
      const said = heard(state, { kind: 'choice', choice: 'restartNo' });
      return say(said, [{ key: 'restartCancelled' }], ask.resume);
    }

    case 'say': {
      const said = heard(state, { kind: 'text', text: event.text });
      return say(said, replyLines(notes), resumeAsk(state));
    }

    case 'notUnderstood': {
      const said = event.text ? heard(state, { kind: 'text', text: event.text }) : state;
      return say(said, [{ key: NOT_READ[event.reason] }], resumeAsk(state));
    }

    case 'understood':
      return understood(heard(state, { kind: 'text', text: event.text }), event.moves, notes);

    case 'confirmed': {
      const { newWords, reviews, minutes } = event.today;
      const said = heard(state, { kind: 'choice', choice: 'start' });
      const line: Line =
        newWords + reviews === 0
          ? { key: 'savedNothingToday' }
          : { key: 'saved', params: { count: newWords, reviews, minutes } };
      return say({ ...said, stage: 'saved' }, [line], { kind: 'saved' });
    }
  }
}

const NOT_READ: Record<NotReadReason, string> = {
  unclear: 'notUnderstood',
  offline: 'notReadOffline',
  busy: 'notReadBusy',
  timeout: 'notReadTimeout',
  remindersOff: 'notReadRemindersOff',
};

/** Answers about planning and memory, with the plan's own numbers when they are known. */
function topicLines(state: ConversationState, topic: CoachTopic, plan: PlanResult | null): Line[] {
  switch (topic) {
    case 'fsrs':
      return [{ key: 'topicFsrs', params: { retention: state.retention } }];
    case 'forgotten':
      return [{ key: 'topicForgotten' }];
    case 'established':
      return [{ key: 'topicEstablished', params: { percent: percentOf(state.draft.target) } }];
    case 'workload':
      return plan
        ? [{ key: 'topicWorkload', params: { minutes: plan.plan.minutes } }]
        : [{ key: 'topicWorkloadUnknown' }];
    case 'missedDays':
      return [{ key: 'topicMissedDays' }];
    case 'finish':
      return [{ key: 'topicFinishUnknown' }];
    case 'adjust':
      return [{ key: 'topicAdjust' }];
    case 'other':
      return [{ key: 'topicOther' }];
  }
}

/**
 * Whether the learner did something between `before` (when a typed message was sent to the
 * AI) and `after` (when its answer came): its moves were read against an older conversation
 * and must not overwrite newer decisions. Plans being worked out meanwhile don't count.
 */
export function outdated(before: ConversationState, after: ConversationState): boolean {
  const lastLearner = (s: ConversationState) =>
    s.entries.filter((e) => e.from === 'learner').at(-1)?.id ?? null;
  return before.ledger !== after.ledger || lastLearner(before) !== lastLearner(after);
}

/** Whether typed text is taken now (not while the plan is worked out, nor for folders). */
export function typingStep(
  state: ConversationState,
): 'plan' | 'minutes' | 'deadline' | 'reminders' | 'whatIf' | null {
  const ask = currentAsk(state);
  switch (ask?.kind) {
    case 'proposal':
    case 'card':
    case 'retry':
      return 'plan';
    case 'times':
      return 'minutes';
    case 'deadline':
      return 'deadline';
    case 'reminders':
      return 'reminders';
    case 'whatIf':
      return 'whatIf';
    default:
      return null;
  }
}

export { isSendFailure };
