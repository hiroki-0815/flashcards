// Study Coach: how long the coach "types" before each line appears, so the conversation reads
// like a chat instead of arriving all at once. Pure: no React or timers.

/** Shortest pause, even for "Got it." */
export const MIN_TYPING_MS = 550;
/** Longest pause: a long explanation never keeps the learner waiting more than this. */
export const MAX_TYPING_MS = 1600;
/** About how fast the coach "types" (an unhurried chat partner). */
const MS_PER_CHARACTER = 22;

/** The pause before a line of `text` appears. */
export function typingDelay(text: string): number {
  const length = [...text.trim()].length;
  return Math.min(MAX_TYPING_MS, Math.max(MIN_TYPING_MS, 300 + length * MS_PER_CHARACTER));
}

/** One bubble in the order it appears: a learner's answer (at once) or one line of the coach. */
export type RevealStep =
  | { kind: 'learner'; entryId: number }
  | { kind: 'line'; entryId: number; line: number; delayMs: number };

/** Every bubble of the conversation in order, with the coach's typing pauses. */
export function revealSteps(
  entries: readonly (
    { id: number; from: 'learner' } | { id: number; from: 'coach'; texts: string[] }
  )[],
): RevealStep[] {
  return entries.flatMap((entry): RevealStep[] =>
    entry.from === 'learner'
      ? [{ kind: 'learner', entryId: entry.id }]
      : entry.texts.map((text, line) => ({
          kind: 'line',
          entryId: entry.id,
          line,
          delayMs: typingDelay(text),
        })),
  );
}
