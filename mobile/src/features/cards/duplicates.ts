// Duplicate warnings (task 5.3): pure rules, no database.
import { searchKey } from '@/lib/text';

type Words = { term: string; reading: string | null };

/**
 * True when two cards look like the same word. Compared after normalizing widths, spaces,
 * case and katakana → hiragana (searchKey):
 * - the words match (改札 = 改札, ｶﾒﾗ = カメラ = かめら);
 * - or one card's word is the other's reading (かいさつ typed for 改札 / かいさつ).
 * Two readings alone never match: 橋 and 箸 are both はし but different words.
 */
export function isSameWord(a: Words, b: Words): boolean {
  const term = (w: Words) => searchKey(w.term);
  const reading = (w: Words) => (w.reading ? searchKey(w.reading) : '');
  if (term(a) === '' || term(b) === '') return false;
  return (
    term(a) === term(b) ||
    (reading(b) !== '' && term(a) === reading(b)) ||
    (reading(a) !== '' && reading(a) === term(b))
  );
}

/** The existing cards that look like the word being typed, leaving out the card itself. */
export function findDuplicates<T extends Words & { id: string }>(
  typed: Words,
  cards: readonly T[],
  excludeId?: string,
): T[] {
  return cards.filter((card) => card.id !== excludeId && isSameWord(typed, card));
}
