// What the screens show about memorizing a goal (M3): turned from the engine's results into
// plain values, so screens never compute a date or a chance themselves. Pure. Every date,
// count and minute here comes from the memorization forecast or the deadline check.
import type { DeadlineAlternative, DeadlineCheck, Likelihood, ShortfallReason } from './deadline';
import { daysBetween, type DayKey } from './goalPlan';
import type { MemorizationPlan, Milestones } from './memorizationPlan';
import {
  firstLearningRange,
  maintenanceMinutes,
  reachedRange,
  type Calibration,
  type DayRange,
  type MemorizationForecast,
  type Target,
} from './memorization';

/** Why a forecast is less certain, said in plain words on screen. */
export type OutlookNote =
  /** Too little of the learner's own history yet: the forecast leans on general defaults. */
  | 'newLearner'
  /** 95% or 100%: the last few hard words decide it and can take much longer. */
  | 'highTarget'
  /** The runs disagree a lot about when (or some don't get there within a year). */
  | 'wideRange'
  /** All-word goals: a short record that looks worse than usual: a typical learner's dates. */
  | 'typicalLearner';

export type OutlookPeriod =
  /** Already at the target today. */
  | { kind: 'reached' }
  /** Likely around `likely`; possibly as late as `late` (null: maybe not within a year). */
  | { kind: 'range'; likely: DayKey; late: DayKey | null }
  /** Not within a year at this daily time. */
  | { kind: 'notWithinYear' }
  /** Every word (100%) of a goal too large to simulate word by word: no honest date. */
  | { kind: 'cannotEstimate' };

export type DeadlineOutlook =
  | { day: DayKey; estimable: false }
  | {
      day: DayKey;
      estimable: true;
      likelihood: Likelihood;
      reason: ShortfallReason | null;
      /** Words likely memorized on the deadline (the median run). */
      realisticWords: number;
      alternatives: DeadlineAlternative[];
    };

export type Outlook = {
  target: Target;
  totalWords: number;
  /** The words the target means (90% of 50: 45). */
  targetWords: number;
  period: OutlookPeriod;
  /** Secondary: when every word is first studied. */
  firstLearning: DayRange | null;
  /** Secondary: minutes a day (all reviews) once the target is reached; null: not known. */
  maintenanceMinutes: number | null;
  deadline: DeadlineOutlook | null;
  notes: OutlookNote[];
  /**
   * An all-word goal (P4b): its milestones at its daily time, from the same plan as the coach's
   * (`period` is then when every word is likely memorized).
   */
  allWords?: {
    milestones: Milestones;
    minutes: number;
    /** No date for every word, but another daily time has one: this daily time is the limit. */
    timeLimited: boolean;
    /**
     * No date for every word while the record is provisional: not a reliable "not within a
     * year", only too little to go on yet (said apart from a reliable one).
     */
    unsure: boolean;
  };
};

/** The fewest words that make the target (90% of 47 words: 43). */
// (For 90% and 95%, target * total has no rounding error that crosses a whole number: checked
// for every goal size up to 200,000 words.)
export const wordsForTarget = (target: Target, total: number) => Math.ceil(target * total);

export function buildOutlook({
  forecast,
  check,
  target,
  confidence,
}: {
  /** The plan's forecast over the whole horizon. */
  forecast: MemorizationForecast;
  /** The deadline check, for a goal with a deadline. */
  check: DeadlineCheck | null;
  target: Target;
  /** How far the forecast is the learner's own (calibration): provisional until enough history. */
  confidence: Calibration['confidence'];
}): Outlook {
  const range = reachedRange(forecast, target);
  let period: OutlookPeriod;
  if (target === 1 && forecast.sampled) period = { kind: 'cannotEstimate' };
  else if (!range) period = { kind: 'notWithinYear' };
  else if (range.likely === forecast.today && range.late === forecast.today)
    period = { kind: 'reached' };
  else period = { kind: 'range', likely: range.likely, late: range.late };

  const notes: OutlookNote[] = [];
  if (confidence === 'provisional') notes.push('newLearner');
  if (target > 0.9) notes.push('highTarget');
  if (period.kind === 'range' && isWide(forecast.today, period.likely, period.late)) {
    notes.push('wideRange');
  }

  const minutes =
    period.kind === 'reached' || period.kind === 'range'
      ? maintenanceMinutes(forecast, target)
      : null;
  return {
    target,
    totalWords: forecast.totalWords,
    targetWords: wordsForTarget(target, forecast.totalWords),
    period,
    firstLearning: firstLearningRange(forecast),
    maintenanceMinutes: minutes === null ? null : Math.max(1, Math.round(minutes)),
    deadline: check ? deadlineOutlook(check) : null,
    notes,
  };
}

/**
 * A range is wide when "possibly as late as" is far after "likely": more than two weeks and
 * more than half again the time to the likely day, or not within the horizon at all.
 */
function isWide(today: DayKey, likely: DayKey, late: DayKey | null): boolean {
  if (late === null) return true;
  const spread = daysBetween(likely, late);
  return spread > 14 && spread > daysBetween(today, likely) / 2;
}

export function deadlineOutlook(check: DeadlineCheck): DeadlineOutlook {
  if (!check.estimable) return { day: check.deadline, estimable: false };
  return {
    day: check.deadline,
    estimable: true,
    likelihood: check.likelihood,
    reason: check.reason,
    realisticWords: check.realistic.words,
    alternatives: check.alternatives,
  };
}

/**
 * An all-word goal's outlook (P4b), read from its plan (the coach's planning result for the
 * goal's words, daily time and deadline), so the goal's screens say what the coach said.
 */
export function allWordOutlook(
  plan: MemorizationPlan,
  confidence: Calibration['confidence'],
  today: DayKey,
): Outlook {
  const details = plan.allWords!;
  const all = details.chosen.milestones.all;
  const period: OutlookPeriod = !all
    ? { kind: 'notWithinYear' }
    : all.likely === today && all.late === today
      ? { kind: 'reached' }
      : { kind: 'range', likely: all.likely, late: all.late };
  const notes: OutlookNote[] = [];
  if (details.basis === 'typical') notes.push('typicalLearner');
  else if (confidence === 'provisional') notes.push('newLearner');
  return {
    target: 1,
    totalWords: plan.totalWords,
    targetWords: plan.totalWords,
    period,
    firstLearning: details.chosen.milestones.firstLearning,
    maintenanceMinutes: null,
    deadline: plan.deadline ? deadlineOutlook(plan.deadline) : null,
    notes,
    allWords: {
      milestones: details.chosen.milestones,
      minutes: plan.minutes,
      timeLimited: !all && details.efficient !== null && confidence !== 'provisional',
      unsure: !all && confidence === 'provisional',
    },
  };
}
