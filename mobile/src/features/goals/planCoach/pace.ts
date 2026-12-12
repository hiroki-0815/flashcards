// M4.3 (2026-12-12): the daily time the coach proposes when the learner gave no exact time,
// from the engine's own results and the learner's decisions. Pure: no engine runs of its own
// (it asks for a plan at a time when it needs one), no React.
//
// - An exact time is the learner's: never changed here.
// - Otherwise the engine's choice (the efficient time, or its time for a deadline), unless:
//   - the learner *said* they want to finish sooner and the engine has a faster-progress pace
//     (one only exists when it is meaningfully faster): that pace, never the longest time;
//   - the learner has a limit: never above it. When the engine's time is above it, the plan uses
//     the limit and says so; when the faster pace is above it, the limit is used only if the
//     engine finds it meaningfully faster than the efficient time, else the efficient time.
// - Short sessions (said or inferred) keep the efficient time: shorter times are offered, the
//   shortest is never chosen for the learner. Inferred wishes never choose a pace: they are
//   offered (the faster pace is offered with every plan that has one).
import { meaningfullyFaster } from '../allWordPlan';
import type { DayKey } from '../goalPlan';
import type { MemorizationPlan, Milestones } from '../memorizationPlan';
import type { Ledger } from './ledger';

export type PaceReason =
  /** Said "sooner": the engine's faster-progress pace. */
  | 'faster'
  /** Said "sooner", the faster pace is above the limit: the limit, meaningfully sooner. */
  | 'fasterWithinLimit'
  /** Said "sooner", the faster pace is above the limit, and within it nothing is meaningfully
   * sooner: the engine's time is kept. */
  | 'notFasterWithinLimit'
  /** The engine's time is above the limit: the limit. */
  | 'limit';

export type Pace = {
  /** The daily time to plan with; null: the engine's own choice. */
  minutes: number | null;
  reason: PaceReason;
  /** The engine's time, the faster pace and the limit, for saying why. */
  recommended: number;
  faster: number | null;
  limit: number | null;
};

export type PaceStep =
  /** The engine's own choice stands; nothing to say. */
  | { kind: 'engine' }
  | { kind: 'pace'; pace: Pace }
  /** The plan at these minutes is needed first (worked out by the engine, then asked again). */
  | { kind: 'check'; minutes: number };

/** Whether the learner said (not: was read as wanting) they want to finish sooner. */
export const saidSooner = (ledger: Ledger) =>
  ledger.preferences.some((p) => p.kind === 'wantsToFinishSooner' && p.origin === 'learner');

const own = (m: { simulated?: Milestones; milestones: Milestones }) => m.simulated ?? m.milestones;

/**
 * The pace for a plan whose daily time nobody gave exactly. `base`: the engine's plan for the
 * request as decided (daily time null); `at`: a plan already worked out at a daily time.
 */
export function choosePace(
  today: DayKey,
  ledger: Ledger,
  base: MemorizationPlan,
  at: (minutes: number) => MemorizationPlan | null,
): PaceStep {
  if (ledger.minutes.value !== null) return { kind: 'engine' };
  const engine = base.minutes;
  const limit = ledger.limit.origin === 'learner' ? ledger.limit.value : null;
  const fasterPace = base.allWords?.faster ?? null;
  const faster = fasterPace && fasterPace.minutes > engine ? fasterPace.minutes : null;
  const why = { recommended: engine, faster, limit };
  if (saidSooner(ledger) && faster !== null) {
    if (limit === null || faster <= limit) {
      return { kind: 'pace', pace: { minutes: faster, reason: 'faster', ...why } };
    }
    if (limit > engine && base.allWords) {
      const within = at(limit);
      if (!within) return { kind: 'check', minutes: limit };
      const sooner =
        !!within.allWords &&
        meaningfullyFaster(today, own(base.allWords.chosen), own(within.allWords.chosen));
      return sooner
        ? { kind: 'pace', pace: { minutes: limit, reason: 'fasterWithinLimit', ...why } }
        : { kind: 'pace', pace: { minutes: null, reason: 'notFasterWithinLimit', ...why } };
    }
  }
  if (limit !== null && engine > limit) {
    return { kind: 'pace', pace: { minutes: limit, reason: 'limit', ...why } };
  }
  return { kind: 'engine' };
}
