// M4.1 (approved 2026-12-11): the conversation's ledger. Every value of the plan being made
// (the words, the daily time, the deadline, reminders) is a *decision* that keeps where it came
// from (its origin), apart from its value and from whether the learner confirmed it. The value
// the plan resolves to (the engine's recommended minutes when the time is delegated) is read
// from the plan, never written over the decision.
//
// The learner's messages become *moves* (from taps and today's AI actions in M4.1; from the AI
// directly in M4.2), applied in order by `applyMoves`. Rules (docs/development-plan.md, M4):
// - within one message the last firm value for a slot wins (a correction);
// - a learner's value replaces any earlier one (a change of mind);
// - an inferred value never replaces anything and never takes effect unconfirmed: it waits as a
//   suggestion, like a hedged value ("20ぐらいかな"), until the learner confirms or rejects it;
// - delegating "every open slot" leaves the learner's own values as they are;
// - hypothetical questions, comparisons, dissatisfaction, questions and chat change nothing:
//   a number in a message is not a change by itself.
// Pure: no React, no engine.
import type { CoachTopic, Preference } from '../coach/coachState';
import type { DayKey } from '../goalPlan';
import type { Target } from '../memorization';

/**
 * Who decided a value. `learner`: said or tapped it. `delegated`: left it to the coach ("you
 * decide"): the engine's choice. `inferred`: read from context, never said. `coach`: the coach's
 * recommendation, taken by the learner. `default`: nobody decided it yet.
 */
export type Origin = 'learner' | 'delegated' | 'inferred' | 'coach' | 'default';

export type Decision<V> = {
  /** As decided. Minutes null: the engine's recommendation; deadline null: none (own pace). */
  value: V;
  origin: Origin;
  /** Whether the learner confirmed it (said it, delegated it, or accepted it). */
  confirmed: boolean;
  /** The conversation entry it came from (a pointer, never the learner's text); null: none. */
  turn: number | null;
};

/** The values a message can set by typing or tapping (folders are picked by tapping). */
export type Values = {
  minutes: number | null;
  deadline: DayKey | null;
  /** null: not decided yet; []: no reminders. */
  reminders: string[] | null;
  /**
   * The most minutes a day the learner can study (M4.3, "30分まで"); null: no limit. Apart from
   * `minutes`, an exact time: the coach chooses the time within it.
   */
  limit: number | null;
};
export type Slot = keyof Values;
export const SLOTS: readonly Slot[] = ['minutes', 'deadline', 'reminders', 'limit'];
/** The slots a plan needs (left to the coach by "you decide the rest"); a limit is not one. */
const PLAN_SLOTS: readonly Slot[] = ['minutes', 'deadline', 'reminders'];

export type PreferenceNote = {
  kind: Preference;
  /** `learner`: said so; `inferred`: read from context (shapes proposals, never a rule). */
  origin: 'learner' | 'inferred';
  turn: number | null;
};

export type Ledger = {
  places: Decision<string[] | null>;
  minutes: Decision<Values['minutes']>;
  deadline: Decision<Values['deadline']>;
  reminders: Decision<Values['reminders']>;
  limit: Decision<Values['limit']>;
  target: Target;
  /** Values waiting for the learner's yes (hedged, inferred, previewed): not in the plan. */
  suggestions: { [S in Slot]?: Decision<Values[S]> };
  preferences: PreferenceNote[];
};

type SetMove = {
  [S in Slot]: {
    kind: 'set';
    slot: S;
    value: Values[S];
    certainty: 'firm' | 'hedged';
    origin: 'learner' | 'inferred';
  };
}[Slot];

export type Move =
  | { kind: 'places'; placeIds: string[] }
  /** Changing the plan: a value given, corrected or (hedged / inferred) suggested. */
  | SetMove
  /** Back to undecided ("let's not fix the time after all"). */
  | { kind: 'clear'; slot: Slot }
  /** Leaving slots to the coach; 'open': every slot nobody decided yet. */
  | { kind: 'delegate'; slots: readonly Slot[] | 'open' }
  /** Taking the coach's recommendation for a slot ("Your recommendation"). */
  | { kind: 'takeRecommendation'; slot: Slot }
  | { kind: 'preference'; preference: Preference; origin: 'learner' | 'inferred' }
  /** Yes to the waiting suggestions (all, or these slots). */
  | { kind: 'confirm'; slots?: readonly Slot[] }
  /** No to the waiting suggestions. */
  | { kind: 'reject' }
  /** Accepting the plan as proposed: the coach's choices become confirmed, as the coach's. */
  | { kind: 'acceptPlan' }
  // Moves that change nothing by themselves (the policy answers them):
  | { kind: 'hypothetical'; values: Partial<Values> }
  | { kind: 'compare'; values: Partial<Values>[] }
  | { kind: 'dissatisfied'; about: 'time' | 'date' | 'plan' }
  | { kind: 'question'; topic: CoachTopic }
  | { kind: 'chat' }
  | { kind: 'unclear' };

const undecided = <V>(value: V): Decision<V> => ({
  value,
  origin: 'default',
  confirmed: false,
  turn: null,
});

const DEFAULTS: Values = { minutes: null, deadline: null, reminders: null, limit: null };
/** What a delegated slot means: the engine's time, no deadline (own pace), no reminders. */
const DELEGATED: Values = { minutes: null, deadline: null, reminders: [], limit: null };

export function emptyLedger(target: Target): Ledger {
  return {
    places: undecided(null),
    minutes: undecided(DEFAULTS.minutes),
    deadline: undecided(DEFAULTS.deadline),
    reminders: undecided(DEFAULTS.reminders),
    limit: undecided(DEFAULTS.limit),
    target,
    suggestions: {},
    preferences: [],
  };
}

/** Preferences that can't both hold: the later learner statement wins. */
const CONFLICTS: readonly [Preference, Preference][] = [
  ['prefersOwnPace', 'prefersDeadline'],
  ['prefersOwnPace', 'wantsToFinishSooner'],
];
const conflicting = (a: Preference, b: Preference) =>
  CONFLICTS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** A slot nobody decided yet (the coach may decide it, or ask). */
export const isOpen = (ledger: Ledger, slot: Slot) => ledger[slot].origin === 'default';

function withDecision<S extends Slot>(ledger: Ledger, slot: S, decision: Decision<Values[S]>) {
  const { [slot]: _dropped, ...suggestions } = ledger.suggestions;
  return reconciled({ ...ledger, [slot]: decision, suggestions } as Ledger, slot);
}

/**
 * An exact time and a limit that contradict each other: the one just decided (`slot`) is the
 * learner's latest word, so it stands and the other goes back to nobody's. A time above the
 * limit drops the limit; a limit below the time leaves the time to the coach, within it.
 */
function reconciled(ledger: Ledger, slot: Slot): Ledger {
  const { minutes, limit } = ledger;
  if (minutes.value === null || limit.value === null || minutes.value <= limit.value) return ledger;
  if (slot === 'minutes') return { ...ledger, limit: undecided(DEFAULTS.limit) };
  if (slot === 'limit') return { ...ledger, minutes: undecided(DEFAULTS.minutes) };
  return ledger;
}

function withSuggestion<S extends Slot>(ledger: Ledger, slot: S, decision: Decision<Values[S]>) {
  return { ...ledger, suggestions: { ...ledger.suggestions, [slot]: decision } };
}

function addPreference(ledger: Ledger, note: PreferenceNote): Ledger {
  const { preferences } = ledger;
  const outranked = preferences.some(
    (p) =>
      p.origin === 'learner' &&
      note.origin === 'inferred' &&
      (p.kind === note.kind || conflicting(p.kind, note.kind)),
  );
  if (outranked) return ledger;
  // Otherwise the newer note replaces the same kind and any it conflicts with (for an inferred
  // note those can only be inferred: a learner's would have outranked it).
  const kept = preferences.filter((p) => p.kind !== note.kind && !conflicting(p.kind, note.kind));
  return { ...ledger, preferences: [...kept, note] };
}

function applyMove(ledger: Ledger, move: Move, turn: number | null): Ledger {
  switch (move.kind) {
    case 'places':
      return {
        ...ledger,
        places: { value: move.placeIds, origin: 'learner', confirmed: true, turn },
      };
    case 'set': {
      const decision = { value: move.value, origin: move.origin, turn };
      // Inferred or hedged: a suggestion only, whatever was there before.
      if (move.origin === 'inferred' || move.certainty === 'hedged') {
        return withSuggestion(ledger, move.slot, { ...decision, confirmed: false });
      }
      return withDecision(ledger, move.slot, { ...decision, confirmed: true });
    }
    case 'clear':
      return withDecision(ledger, move.slot, undecided(DEFAULTS[move.slot]));
    case 'delegate': {
      const slots =
        move.slots === 'open' ? PLAN_SLOTS.filter((s) => isOpen(ledger, s)) : move.slots;
      return slots.reduce(
        (next, slot) =>
          withDecision(next, slot, {
            value: DELEGATED[slot],
            origin: 'delegated',
            confirmed: true,
            turn,
          }),
        ledger,
      );
    }
    case 'takeRecommendation':
      return withDecision(ledger, move.slot, {
        value: DELEGATED[move.slot],
        origin: 'coach',
        confirmed: true,
        turn,
      });
    case 'preference':
      return addPreference(ledger, { kind: move.preference, origin: move.origin, turn });
    case 'confirm': {
      const slots = move.slots ?? SLOTS;
      return slots.reduce((next, slot) => {
        const waiting = next.suggestions[slot];
        return waiting ? withDecision(next, slot, { ...waiting, confirmed: true }) : next;
      }, ledger);
    }
    case 'reject':
      return { ...ledger, suggestions: {} };
    case 'acceptPlan': {
      // The time and deadline in effect are now the learner's choice; who chose them is kept,
      // and what nobody chose becomes the coach's. Reminders stay open (asked next).
      const accepted = <V>(d: Decision<V>): Decision<V> =>
        d.origin === 'default'
          ? { ...d, origin: 'coach', confirmed: true, turn }
          : { ...d, confirmed: true };
      return { ...ledger, minutes: accepted(ledger.minutes), deadline: accepted(ledger.deadline) };
    }
    case 'hypothetical':
    case 'compare':
    case 'dissatisfied':
    case 'question':
    case 'chat':
    case 'unclear':
      return ledger;
  }
}

/** The ledger after a message's moves, applied in order; `turn`: the message's entry. */
export function applyMoves(ledger: Ledger, moves: readonly Move[], turn: number | null): Ledger {
  return moves.reduce((next, move) => applyMove(next, move, turn), ledger);
}

/** The values in effect (suggestions left out): what the plan is worked out for. */
export function valuesOf(ledger: Ledger) {
  return {
    placeIds: ledger.places.value,
    minutes: ledger.minutes.value,
    deadline: ledger.deadline.value,
    reminderTimes: ledger.reminders.value,
    limit: ledger.limit.value,
    target: ledger.target,
  };
}

/** The values if the waiting suggestions were confirmed: what a preview shows. */
export const previewValues = (ledger: Ledger) =>
  valuesOf(applyMoves(ledger, [{ kind: 'confirm' }], null));

/** The preferences' kinds, as the AI reads them (v5). */
export const preferenceKinds = (ledger: Ledger): Preference[] =>
  ledger.preferences.map((p) => p.kind);
