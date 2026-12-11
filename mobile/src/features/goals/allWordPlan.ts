// The all-word plan (P4b): one planning result for the coach, the goal screen and Today, built
// on AllWordsPlanner. It fills the same MemorizationPlan the screens already read, with the
// all-word details: milestones (first learning, 90% and 95% held, all words), the efficient
// pace, and a faster-progress pace only when it meaningfully and reliably helps.
//
// - Provisional record that looks worse than usual: every daily time is worked out for a typical
//   learner (labelled provisional), so every time the learner can choose has a date.
// - A deadline: likely / uncertain / unlikely from the planner; when not likely, the fewest
//   minutes that make it likely (when more time helps) and the first later day the engine
//   finds likely at the chosen time (checked, never assumed).
// - Daily times are simulated one by one, so a longer time's median can land later than a
//   shorter one's within their ranges (P7, 2026-12-11: e.g. 95% on 18 Jan at 20 min, 8 Mar at
//   30 min, both inside 18 Jan–22 Mar). Each time's dates are reconciled with every longer
//   time's: the later of the two is shown for both (similar outcomes), never an earlier one.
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

/** Days a later deadline moves while it is not yet likely. */
const LATER_STEP_DAYS = 7;

const latest = (a: DayKey | null, b: DayKey | null): DayKey | null =>
  a === null || b === null ? null : a > b ? a : b;

/**
 * A daily time's milestones reconciled with every longer time's (`longer`): each milestone's
 * likely and late days are the latest among them (null, not within the year, counts as
 * latest). More time then never shows a later date, and no date is earlier than this time's
 * own simulation: where a longer time came out later, the outcomes are within the same range,
 * and both show the later one.
 */
export function reconcileMilestones(own: Milestones, longer: readonly Milestones[]): Milestones {
  const out = { ...own };
  for (const key of ['firstLearning', 'held90', 'held95', 'all'] as const) {
    let range: DayRange | null = own[key];
    for (const other of longer) {
      const theirs = other[key];
      if (range === null || theirs === null) {
        range = null;
        break;
      }
      const likely = latest(range.likely, theirs.likely)!;
      range = { likely, late: latest(range.late, theirs.late) };
    }
    out[key] = range;
  }
  return out;
}

/**
 * The first day from `start`, a week at a time up to `horizon`, that the engine finds likely
 * (`check`), with its chance; null: none within the horizon. Never assumed: each is checked.
 */
export async function checkedLaterDay(
  start: DayKey,
  horizon: DayKey,
  check: (day: DayKey) => Promise<{ verdict: 'likely' | 'unlikely' | 'uncertain'; chance: number }>,
): Promise<{ day: DayKey; chance: number } | null> {
  for (let day = start; day <= horizon; day = addDays(day, LATER_STEP_DAYS)) {
    const { verdict, chance } = await check(day);
    if (verdict === 'likely') return { day, chance };
  }
  return null;
}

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
  // Each time's own simulation, then reconciled with every longer choice.
  const simulated = new Map<number, Awaited<ReturnType<typeof paceAt>>>();
  const simulate = async (m: number) => {
    if (!simulated.has(m)) simulated.set(m, await paceAt(planner, base, m));
    return simulated.get(m)!;
  };
  const reconciled = async (m: number): Promise<Pace> => {
    const own = (await simulate(m)).pace.milestones;
    const longer: Milestones[] = [];
    for (const s of ALL_WORD_MINUTES.filter((x) => x > m)) {
      longer.push((await simulate(s)).pace.milestones);
    }
    return { minutes: m, milestones: reconcileMilestones(own, longer), simulated: own };
  };
  const efficient = recommended ? await reconciled(recommended.minutes) : null;
  const chosen = await reconciled(minutes);
  const chosenAt = (await simulate(minutes)).answer;
  let faster: Pace | null = null;
  const candidate = efficient ? fasterCandidate(efficient.minutes) : null;
  if (efficient && candidate !== null) {
    const pace = await reconciled(candidate);
    // Its shown (reconciled, never earlier) dates against the efficient time's own: a gain
    // reconciling alone could make is not claimed.
    if (meaningfullyFaster(today, efficient.simulated!, pace.milestones)) faster = pace;
  }
  const deadline = request.deadline
    ? await deadlineCheck(planner, base, minutes, request.deadline, chosen)
    : null;
  return {
    target: 1,
    totalWords: chosenAt.forecast.totalWords,
    earliest: null,
    recommendation: recommended ? 'efficient' : 'routine',
    recommendedMinutes,
    minutes,
    reached: chosen.milestones.all,
    moreTimeHelps: faster !== null && minutes < faster.minutes,
    typical: null,
    reviews: reviewLoad(base, minutes),
    deadline,
    allWords: { basis, efficient, chosen, faster },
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
    // A later day at the chosen time: from the plan's late day (or the deadline), checked by
    // the engine and moved a week at a time until likely, within the horizon; none otherwise.
    const from = chosen.milestones.all?.late ?? null;
    const found = await checkedLaterDay(
      from !== null && from > deadline ? from : addDays(deadline, LATER_STEP_DAYS),
      addDays(today, base.horizon - 1),
      (day) => planner.deadline(minutes, daysBetween(today, day), OWN_PACE),
    );
    if (found) alternatives.push({ kind: 'laterDay', ...found });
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
