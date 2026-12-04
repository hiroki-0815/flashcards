// Search ranking: which cards match what the learner typed, best first. Pure.
import { searchKey } from '@/lib/text';

export type Searchable = {
  id: string;
  term: string;
  reading: string | null;
  meaning: string | null;
  createdAt: Date;
};

/** How well a card matches; lower is better. */
const EXACT = 0;
const STARTS = 1;
const CONTAINS = 2;

/**
 * Cards matching every word of `query` (in the word, its reading or its meaning), best first:
 * the word or reading exactly, then starting with the query, then containing it anywhere;
 * newest first among equals. A blank query matches nothing.
 */
export function matchCards<T extends Searchable>(cards: readonly T[], query: string): T[] {
  const key = searchKey(query);
  const words = key.split(' ').filter(Boolean);
  if (words.length === 0) return [];

  const ranked: { card: T; rank: number }[] = [];
  for (const card of cards) {
    const names = [card.term, card.reading].filter((x): x is string => !!x).map(searchKey);
    const all = [...names, card.meaning ? searchKey(card.meaning) : ''].join('\n');
    if (!words.every((word) => all.includes(word))) continue;
    const rank = names.some((n) => n === key)
      ? EXACT
      : names.some((n) => n.startsWith(key))
        ? STARTS
        : CONTAINS;
    ranked.push({ card, rank });
  }
  return ranked
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.card.createdAt.getTime() - a.card.createdAt.getTime() ||
        (a.card.id < b.card.id ? -1 : 1),
    )
    .map((r) => r.card);
}
