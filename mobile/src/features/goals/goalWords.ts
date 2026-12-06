// Goals with fewer words (C8): which words a smaller goal covers. Pure.
//
// Words already started stay in the goal (they are under review anyway, and leaving them out
// would hide progress). Then come as many never-studied words as fit, in the order new words
// are introduced everywhere else (the oldest added first), so the words a learner meets are
// the ones the goal counts. The rest stay in their folders for a later goal.

export type WordRow = { id: string; state: number; createdAt: Date };

const byAdded = (a: WordRow, b: WordRow) =>
  a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The goal's words: every started word, plus the first `newWords` never-studied ones. */
export function pickGoalWords(rows: readonly WordRow[], newWords: number): string[] {
  const unique = [...new Map(rows.map((row) => [row.id, row])).values()];
  const started = unique.filter((row) => row.state !== 0).sort(byAdded);
  const fresh = unique
    .filter((row) => row.state === 0)
    .sort(byAdded)
    .slice(0, Math.max(0, Math.floor(newWords)));
  return [...started, ...fresh].map((row) => row.id);
}
