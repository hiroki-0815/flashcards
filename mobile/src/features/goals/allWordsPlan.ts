// Planning for all-word goals (P4b, approved 2026-12-10): the completion period of a deck at a
// daily time, the recommended daily time, and whether a deadline works, with only as much
// simulation as each answer needs.
//
// - Reuse: a forecast is a `ForecastSession` per input (cached): more runs or more days continue
//   what was simulated (tested equal to simulating at once).
// - Early termination, exact: days stop being added once every run has seen each of its sampled
//   words memorized at least once (nothing about the slow tail is still unknown) and the late
//   completion day lies inside the simulated days; the answer is then the same as with every
//   day of the horizon simulated (a day never depends on later days).
// - Adaptive runs: 16 first; more (32, then 64) only when the forecast's own uncertainty (a
//   bootstrap over its runs, validated to track the spread between seeds) is too large for a
//   month-level period, or a decision is close.
// - The period is the forecast averaged over those bootstrap samples, so it widens where the
//   estimate itself is uncertain (calibration measured in the validation harness).
// - Recommendation: the shortest daily time, tried from the shortest up, whose late completion
//   is within NEAR_SHARE of the hour's (45 min's when the hour has no late day), unless the hour
//   is better by more than that plus one standard error of the difference (more time only when
//   it reliably helps). Close calls get more runs; still close at the most runs: the shorter
//   time. Tried upward, a wrong verdict moves the pick one step (a binary search tested 20 min
//   first and one unlucky verdict there gave 30 or 45: iPhone, 2026-12-10).
// - Deadline: likely when the chance is at least 70%, unlikely at most 30%, else uncertain; when
//   the uncertainty overlaps a threshold, more runs, then "uncertain" rather than a guess.
import { dayAt, deckForecast, type DeckForecast } from './deckForecast';
import {
  ForecastCancelled,
  ForecastSession,
  growSession,
  type MemorizationForecast,
  type MemorizationInput,
} from './memorization';
import { NEAR_SHARE } from './memorizationPlan';

export const ALL_WORD_MINUTES = [5, 10, 15, 20, 30, 45, 60] as const;
const FIRST_RUNS = 16;
const MAX_RUNS = 64;
/** Days added at a time while the answer is not settled. */
const FIRST_DAYS = 120;
const MORE_DAYS = 60;
/** Bootstrap samples for the forecast's own uncertainty. */
const BOOTSTRAP = 8;
/**
 * Month-level precision: the late day's standard error (bootstrap) at most two weeks. Tighter
 * (5%, a week) sent most forecasts to 64 runs for day-level precision nobody sees (validation
 * 2026-12-10: 3.5 s median per period instead of 1.8 s at a fixed 32).
 */
const PERIOD_PRECISION_DAYS = 14;
/**
 * The standard error of the difference between two daily times' late days, as a share of the
 * late day at 32 runs (shrinking with √runs). Measured across seeds with the same random
 * streams for every time (validation 2026-12-09); the bootstrap over each forecast alone
 * overstates it, since both times share their seeds, and accepted a far shorter time.
 */
const DIFFERENCE_SE_AT_32 = 0.05;
export const LIKELY_CHANCE = 0.7;
export const UNLIKELY_CHANCE = 0.3;
/** Standard errors a recommendation's margin must clear to count as decided. */
const DECIDED_SE = 2;
/** Longest stretch of work between pauses for the UI (about a frame). */
const FRAME_MS = 12;

export type Period = {
  /** Day indexes from today: as likely as not by `likely`; most likely (80%) by `late`. */
  likely: number | null;
  late: number | null;
  /** The late day's standard error (days), from the bootstrap; null without a late day. */
  lateSe: number | null;
};

export type DeckAnswer = {
  period: Period;
  /** Chance of completion by the end of each day (averaged over the bootstrap). */
  completed: Float64Array;
  /** The same chance's standard error by day. */
  completedSe: Float64Array;
  deck: DeckForecast;
  forecast: MemorizationForecast;
  runs: number;
  days: number;
};

export type Work = { forecasts: number; runsSimulated: number; daysSimulated: number };

/** Cached sessions for one planning conversation (same learner data, same "now"). */
export class AllWordsPlanner {
  private sessions = new Map<string, ForecastSession>();
  private answers = new Map<string, DeckAnswer>();
  readonly work: Work = { forecasts: 0, runsSimulated: 0, daysSimulated: 0 };

  private lastPause = Date.now();
  /** Told which daily time is being worked out (for "calculating 15 min a day…"). */
  onStep?: (minutes: number | null) => void;

  constructor(
    private readonly base: MemorizationInput,
    /** Cancels the work under way; replaceable, so one planner serves a whole conversation. */
    public signal?: AbortSignal,
    /** How to let the UI draw (tests can count or skip pauses). */
    private readonly pause: () => Promise<void> = () =>
      new Promise((resolve) => setTimeout(resolve, 0)),
  ) {}

  /** Lets the UI draw when the last pause was a frame ago; stops when cancelled. */
  private async breathe(): Promise<void> {
    if (Date.now() - this.lastPause < FRAME_MS) return;
    await this.pause();
    if (this.signal?.aborted) throw new ForecastCancelled();
    this.lastPause = Date.now();
  }

  private session(minutes: number | null, deadline: MemorizationInput['newWords']) {
    const key = JSON.stringify([minutes, deadline]);
    let s = this.sessions.get(key);
    if (!s) {
      s = new ForecastSession({ ...this.base, minutesPerDay: minutes, newWords: deadline });
      this.sessions.set(key, s);
      this.work.forecasts++;
    }
    return { key, session: s };
  }

  /** Grows a session to `runs` runs and as many days as settle the answer; reads it. */
  private async grow(
    key: string,
    session: ForecastSession,
    runs: number,
    minDays = 0,
  ): Promise<DeckAnswer> {
    const cached = this.answers.get(key);
    if (cached && cached.runs >= runs && cached.days >= Math.min(minDays, session.horizon)) {
      return cached;
    }
    let days = Math.max(session.days, Math.min(Math.max(FIRST_DAYS, minDays), session.horizon));
    for (;;) {
      const before = { runs: session.runCount, days: session.days };
      await growSession(session, runs, days, this.signal, FRAME_MS, this.pause);
      this.lastPause = Date.now();
      this.work.runsSimulated += session.runCount - before.runs;
      this.work.daysSimulated +=
        (session.runCount - before.runs) * session.days +
        before.runs * (session.days - before.days);
      // The deck model (with its bootstrap) only when it can end the loop: the cheap
      // conditions first (the same answer as reading it every step).
      const atEnd = session.days >= session.horizon;
      if (atEnd || (session.settled && session.days >= minDays)) {
        const answer = await read(session.forecast(), () => this.breathe());
        if (atEnd || (answer.period.late !== null && answer.period.late < session.days)) {
          this.answers.set(key, answer);
          return answer;
        }
      }
      days = Math.min(session.horizon, session.days + MORE_DAYS);
    }
  }

  /** The completion period at a daily time, to month-level precision. */
  async period(
    minutes: number | null,
    newWords: MemorizationInput['newWords'] = this.base.newWords,
    minDays = 0,
  ): Promise<DeckAnswer> {
    const { key, session } = this.session(minutes, newWords);
    this.onStep?.(minutes);
    let answer = await this.grow(key, session, Math.max(FIRST_RUNS, session.runCount), minDays);
    while (!preciseEnough(answer) && answer.runs < MAX_RUNS) {
      answer = await this.grow(key, session, answer.runs * 2, minDays);
    }
    return answer;
  }

  /** More runs for a session already started (a close decision). */
  private async refine(
    minutes: number | null,
    newWords: MemorizationInput['newWords'],
    minDays = 0,
  ) {
    const { key, session } = this.session(minutes, newWords);
    const current = this.answers.get(key);
    const runs = Math.min(MAX_RUNS, (current?.runs ?? FIRST_RUNS) * 2);
    return this.grow(key, session, runs, minDays);
  }

  /**
   * The recommended daily time for the deck (no deadline): the shortest time not reliably
   * worse than the hour (see the file comment). Null: not even an hour completes in the horizon.
   */
  async recommend(): Promise<{ minutes: number; answer: DeckAnswer } | null> {
    const own = this.base.newWords;
    // The anchor: the hour, or 45 min when the hour has no late day (a known limit near the
    // horizon: one of them can miss a late day that is there). No date only when neither has.
    let anchorMinutes = 60;
    if ((await this.period(60, own)).period.late === null) {
      anchorMinutes = 45;
      if ((await this.period(45, own)).period.late === null) return null;
    }
    // Whether a time is acceptable: decided with as many runs as the margin needs.
    const acceptable = async (minutes: number): Promise<boolean> => {
      let mine = await this.period(minutes, own);
      let anchor = await this.period(anchorMinutes, own);
      for (;;) {
        const verdict = compare(
          { late: mine.period.late, runs: mine.runs },
          { late: anchor.period.late, runs: anchor.runs },
        );
        if (verdict !== 'close') return verdict === 'acceptable';
        if (mine.runs >= MAX_RUNS && anchor.runs >= MAX_RUNS) return true; // not reliably worse
        if (mine.runs < MAX_RUNS) mine = await this.refine(minutes, own);
        if (anchor.runs < MAX_RUNS) anchor = await this.refine(anchorMinutes, own);
      }
    };
    // The shortest acceptable time, from the shortest up: a wrong verdict on one time moves the
    // pick by one step. (A binary search tested 20 first: one unlucky "worse" there skipped 15
    // entirely and returned 30 or 45.)
    for (const minutes of ALL_WORD_MINUTES.filter((m) => m < anchorMinutes)) {
      if (await acceptable(minutes)) return { minutes, answer: await this.period(minutes, own) };
    }
    return { minutes: anchorMinutes, answer: await this.period(anchorMinutes, own) };
  }

  /** Whether all words are likely complete by deadline day index `day` at a daily time. */
  async deadline(
    minutes: number,
    day: number,
    newWords: MemorizationInput['newWords'],
  ): Promise<{ verdict: 'likely' | 'unlikely' | 'uncertain'; chance: number; answer: DeckAnswer }> {
    // The deadline's own day is simulated (its chance is read there, not extrapolated).
    let answer = await this.period(minutes, newWords, day + 1);
    for (;;) {
      const at = Math.min(day, answer.completed.length - 1);
      const chance = answer.completed[at];
      const se = answer.completedSe[at];
      const overlaps =
        Math.abs(chance - LIKELY_CHANCE) < DECIDED_SE * se ||
        Math.abs(chance - UNLIKELY_CHANCE) < DECIDED_SE * se;
      if (!overlaps || answer.runs >= MAX_RUNS) {
        const verdict =
          overlaps || (chance < LIKELY_CHANCE && chance > UNLIKELY_CHANCE)
            ? 'uncertain'
            : chance >= LIKELY_CHANCE
              ? 'likely'
              : 'unlikely';
        return { verdict, chance, answer };
      }
      answer = await this.refine(minutes, newWords, day + 1);
    }
  }
}

/** Accept, reject, or too close to call, by the approved rule. */
function compare(
  mine: { late: number | null; runs: number },
  anchor: { late: number | null; runs: number },
): 'acceptable' | 'worse' | 'close' {
  if (mine.late === null) return 'worse';
  const threshold = anchor.late! * (1 + NEAR_SHARE);
  const runs = Math.min(mine.runs, anchor.runs);
  const se = DIFFERENCE_SE_AT_32 * anchor.late! * Math.sqrt(32 / runs);
  const margin = mine.late - threshold; // positive: later than the tolerance
  if (margin <= se) return 'acceptable'; // within tolerance + 1 SE: not reliably worse
  if (margin - se >= DECIDED_SE * se) return 'worse';
  return 'close';
}

function preciseEnough(answer: DeckAnswer): boolean {
  const { late, lateSe } = answer.period;
  if (late === null) return answer.deck.tailEstimable; // "not in the horizon": runs agree
  if (!answer.deck.tailEstimable || lateSe === null) return false;
  return lateSe <= PERIOD_PRECISION_DAYS;
}

/** The period from a forecast: the deck model averaged over bootstrap samples of the runs. */
async function read(
  forecast: MemorizationForecast,
  breathe: () => Promise<void>,
): Promise<DeckAnswer> {
  await breathe();
  const deck = deckForecast(forecast);
  const days = forecast.horizon;
  const samples: DeckForecast[] = [];
  let seed = 1;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let b = 0; b < BOOTSTRAP; b++) {
    const runs = forecast.runs.map(
      () => forecast.runs[Math.floor(random() * forecast.runs.length)],
    );
    await breathe();
    samples.push(deckForecast({ ...forecast, runs }));
  }
  const completed = new Float64Array(days);
  const completedSe = new Float64Array(days);
  for (let d = 0; d < days; d++) {
    let sum = deck.completed[d];
    let sq = deck.completed[d] ** 2;
    for (const s of samples) {
      sum += s.completed[d];
      sq += s.completed[d] ** 2;
    }
    const n = samples.length + 1;
    completed[d] = sum / n;
    completedSe[d] = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2));
  }
  const lates = samples.map((s) => dayAt(s.completed, 0.8)).filter((x): x is number => x !== null);
  const late = dayAt(completed, 0.8);
  let lateSe: number | null = null;
  if (late !== null && lates.length >= 2) {
    const mean = lates.reduce((a, b) => a + b, 0) / lates.length;
    lateSe = Math.sqrt(lates.reduce((a, b) => a + (b - mean) ** 2, 0) / (lates.length - 1));
    // A sample that never got there: as uncertain as the horizon left.
    if (lates.length < samples.length) lateSe = Math.max(lateSe, days - late);
  }
  return {
    period: { likely: dayAt(completed, 0.5), late, lateSe },
    completed,
    completedSe,
    deck,
    forecast,
    runs: forecast.runs.length,
    days,
  };
}
