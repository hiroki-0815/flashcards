// "Memory established" (記憶の定着): when a word counts as remembered for goals and progress.
// A product-defined learning milestone from FSRS's own numbers, not a guarantee that the word
// is memorized. The learner never sets or sees these numbers. Pure: no database or React.
import { predictRecall, type Progress } from './scheduler';

/**
 * The criteria, in one place so they can be adjusted from real use (docs/product.md).
 * - LONG_TERM_STATE: FSRS's Review stage (past the learning steps).
 * - MIN_STABILITY_DAYS: FSRS memory stability, the days until recall falls to 90%. The card's
 *   own value, not its review interval (which depends on the learner's memory target).
 * - MIN_RECALL: the chance of recall now, by FSRS's forgetting curve, so a long-overdue word
 *   does not count until it is reviewed again.
 */
export const MEMORY_ESTABLISHED = {
  LONG_TERM_STATE: 2,
  MIN_STABILITY_DAYS: 21,
  MIN_RECALL: 0.85,
} as const;

export type MemoryProgress = Pick<Progress, 'state' | 'stability' | 'lastReview'>;

/** The chance (0–1) the word is recalled at `at`, by FSRS's forgetting curve. */
export function recallChance(memory: MemoryProgress, at: Date): number {
  // The forgetting curve reads only the state, stability and last answer; the other fields
  // are filled so the scheduler accepts the card.
  return predictRecall(
    {
      ...memory,
      due: at,
      difficulty: 0,
      scheduledDays: 0,
      learningSteps: 0,
      reps: 0,
      lapses: 0,
    },
    at,
  );
}

/** Whether the word's memory is established at `at` (all three criteria; never answered: no recall). */
export function isMemoryEstablished(memory: MemoryProgress, at: Date): boolean {
  return (
    memory.state === MEMORY_ESTABLISHED.LONG_TERM_STATE &&
    memory.stability >= MEMORY_ESTABLISHED.MIN_STABILITY_DAYS &&
    recallChance(memory, at) >= MEMORY_ESTABLISHED.MIN_RECALL
  );
}
