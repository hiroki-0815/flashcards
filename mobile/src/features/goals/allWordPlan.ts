// The all-word plan (P4b): one planning result for the coach, the goal screen and Today, built
// on AllWordsPlanner. It fills the same MemorizationPlan the screens already read, with the
// all-word details: milestones (first learning, 90% and 95% held, all words), the efficient
// pace, and a faster-progress pace only when it meaningfully and reliably helps.
//
// - Provisional record that looks worse than usual: every daily time is worked out for a typical
//   learner (labelled provisional), so every time the learner can choose has a date.
// - A deadline: likely / uncertain / unlikely from the planner; when not likely, the fewest
//   minutes that make it likely (when more time helps) and the later day the chosen time gets.
import { HELD_DAYS, heldAt, reachedAt } from './deckForecast';
import type { DeadlineAlternative, DeadlineCheck, ShortfallReason } from './deadline';
import { addDays, daysBetween, toDayKey, type DayKey } from './goalPlan';
import { ALL_WORD_MINUTES, AllWordsPlanner, type DeckAnswer } from './allWordsPlan';
import {
  firstLearningRange,
  type Calibration,
  type DayRange,
  type MemorizationInput,
} from './memorization';
import {
  NEAR_SHARE,
  reviewLoad,
  type MemorizationPlan,
  type Milestones,
  type Pace,
} from './memorizationPlan';

/** A gain worth a second plan: at least two weeks, and NEAR_SHARE of the time it takes. */
const MIN_GAIN_DAYS = 14;
const OWN_PACE = { kind: 'ownPace' } as const;
/** The daily time without a date in the year: a routine at the hour, worked out again later. */
const ROUTINE_MINUTES = 60;

export type AllWordRequest = { minutes: number | null; deadline: DayKey | null };

/** The planner for a goal's words: a typical learner's memory when the record calls for it. */
export function allWordPlanner(
  base: MemorizationInput,
  confidence: Calibration['confidence'],
): { planner: AllWordsPlanner; basis: 'own' | 'typical' } {
  const typical = confidence === 'provisional' && (base.recallOdds ?? 1) < 1;
  const input = { ...base, newWords: OWN_PACE, recallOdds: typical ? 1 : base.recallOdds };
  return { planner: new AllWordsPlanner(input), basis: typical ? 'typical' : 'own' };
}

const range = (today: DayKey, likely: number | null, late: number | null): DayRange | null =>
  likely === null
    ? null
    : { likely: addDays(today, likely), late: late === null ? null : addDays(today, late) };

/** The milestones at a daily time (simulated a little past completion, so 95% can hold). */
export async function paceAt(planner: AllWordsPlanner, base: MemorizationInput, minutes: number) {
  let answer = await planner.period(minutes, OWN_PACE);
  if (answer.period.late !== null) {
    answer = await planner.period(minutes, OWN_PACE, answer.period.late + 2 * HELD_DAYS);
  }
  return { pace: { minutes, milestones: milestonesOf(answer, toDayKey(base.now)) }, answer };
}

export function milestonesOf(answer: DeckAnswer, today: DayKey): Milestones {
  const { deck, period } = answer;
  const held = (target: number) =>
    range(today, heldAt(deck, target, 0.5), heldAt(deck, target, 0.8));
  return {
    firstLearning: firstLearningRange(answer.forecast),
    held90: held(0.9) ?? range(today, reachedAt(deck, 0.9, 0.5), null),
    held95: held(0.95) ?? range(today, reachedAt(deck, 0.95, 0.5), null),
    all: range(today, period.likely, period.late),
  };
}

/** Whether `faster` reliably brings a milestone meaningfully sooner than `efficient`. */
export function meaningfullyFaster(today: DayKey, efficient: Milestones, faster: Milestones) {
  return (['held90', 'held95'] as const).some((m) => {
    const mine = efficient[m];
    const other = faster[m];
    if (!mine || !other) return !mine && !!other?.late;
    // Its late day (most outcomes) against the efficient plan's likely day.
    if (!other.late) return false;
    const gain = daysBetween(other.late, mine.likely);
    const needed = Math.max(MIN_GAIN_DAYS, Math.ceil(NEAR_SHARE * daysBetween(today, mine.likely)));
    return gain >= needed;
  });
}

/** The faster-progress candidate: about twice the efficient time, at most the hour. */
export function fasterCandidate(efficient: number): number | null {
  return ALL_WORD_MINUTES.find((m) => m >= 2 * efficient && m > efficient) ?? null;
}

/** The plan for all words, in the shape every screen reads. */
export async function planAllWords(
  planner: AllWordsPlanner,
  basis: 'own' | 'typical',
  base: MemorizationInput,
  request: AllWordRequest,
): Promise<MemorizationPlan> {
  const today = toDayKey(base.now);
  const recommended = await planner.recommend();
  const recommendedMinutes = recommended?.minutes ?? ROUTINE_MINUTES;
  const minutes = request.minutes ?? recommendedMinutes;
  const efficient = recommended ? (await paceAt(planner, base, recommended.minutes)).pace : null;
  const chosenAt = await paceAt(planner, base, minutes);
  let faster: Pace | null = null;
  const candidate = efficient ? fasterCandidate(efficient.minutes) : null;
  if (efficient && candidate !== null) {
    const pace = (await paceAt(planner, base, candidate)).pace;
    if (meaningfullyFaster(today, efficient.milestones, pace.milestones)) faster = pace;
  }
  const deadline = request.deadline
    ? await deadlineCheck(planner, base, minutes, request.deadline, chosenAt.pace)
    : null;
  return {
    target: 1,
    totalWords: chosenAt.answer.forecast.totalWords,
    earliest: null,
    recommendation: recommended ? 'efficient' : 'routine',
    recommendedMinutes,
    minutes,
    reached: chosenAt.pace.milestones.all,
    moreTimeHelps: faster !== null && minutes < faster.minutes,
    typical: null,
    reviews: reviewLoad(base, minutes),
    deadline,
    allWords: { basis, efficient, chosen: chosenAt.pace, faster },
  };
}

const likelihoodOf = { likely: 'likely', uncertain: 'possible', unlikely: 'unlikely' } as const;

async function deadlineCheck(
  planner: AllWordsPlanner,
  base: MemorizationInput,
  minutes: number,
  deadline: DayKey,
  chosen: Pace,
): Promise<DeadlineCheck & { beforeEarliest: boolean }> {
  const today = toDayKey(base.now);
  const day = Math.max(0, daysBetween(today, deadline));
  const mine = await planner.deadline(minutes, day, OWN_PACE);
  const at = Math.min(day, mine.answer.deck.coverage.length - 1);
  const coverage = mine.answer.deck.coverage[at];
  const alternatives: DeadlineAlternative[] = [];
  let reason: ShortfallReason | null = null;
  if (mine.verdict !== 'likely') {
    // More time only where it makes the day likely; else memory needs more days.
    for (const more of ALL_WORD_MINUTES.filter((m) => m > minutes)) {
      const v = await planner.deadline(more, day, OWN_PACE);
      if (v.verdict === 'likely') {
        alternatives.push({ kind: 'moreMinutes', minutesPerDay: more, chance: v.chance });
        break;
      }
    }
    reason = alternatives.length > 0 ? 'time' : 'consolidation';
    const later = chosen.milestones.all?.late ?? null;
    if (later !== null && later > deadline) {
      alternatives.push({ kind: 'laterDay', day: later, chance: 0.8 });
    }
  }
  return {
    estimable: true,
    deadline,
    target: 1,
    newWords: OWN_PACE,
    forecast: mine.answer.forecast,
    chance: mine.chance,
    reachedChance: mine.chance,
    likelihood: likelihoodOf[mine.verdict],
    reason,
    realistic: { coverage, words: Math.round(coverage * mine.answer.forecast.totalWords) },
    firstLearning: chosen.milestones.firstLearning,
    alternatives,
    beforeEarliest: false,
  };
}
