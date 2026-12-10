// "Memorized at least once" (P4b, all-word goals): a word has met the memorization criteria
// (study/memory.ts, unchanged) at least once when some answer left it in FSRS's Review stage
// with stability of at least the criteria's days. Right after an answer recall is 100%, so the
// recall criterion holds then; stage and stability change only with answers, so the stage an
// answer left is the next answer's "stage before" (or the word's stage now, for its last answer).
// The history is complete: an answer saves the progress and its log together, there is no undo,
// and logs go only with their card. A word that meets the criteria now has met them once.
import { MEMORY_ESTABLISHED } from '@/features/study/memory';

export type AnswerStage = { cardId: string; stability: number; stateBefore: number };
export type CurrentStage = { cardId: string; state: number; stability: number };

const meets = (state: number, stability: number) =>
  state === MEMORY_ESTABLISHED.LONG_TERM_STATE &&
  stability >= MEMORY_ESTABLISHED.MIN_STABILITY_DAYS;

/**
 * The words that have met the criteria at least once. `answers`: every answer, in order by
 * word and time (listAnswerStages); `current`: each studied word's stage and stability now.
 */
export function memorizedOnce(
  answers: readonly AnswerStage[],
  current: readonly CurrentStage[],
): Set<string> {
  const now = new Map(current.map((c) => [c.cardId, c]));
  const once = new Set<string>();
  for (const c of current) if (meets(c.state, c.stability)) once.add(c.cardId);
  for (let i = 0; i < answers.length; i++) {
    const answer = answers[i];
    if (once.has(answer.cardId)) continue;
    const next = answers[i + 1];
    const stageAfter =
      next && next.cardId === answer.cardId ? next.stateBefore : now.get(answer.cardId)?.state;
    if (stageAfter !== undefined && meets(stageAfter, answer.stability)) once.add(answer.cardId);
  }
  return once;
}
