// Pure text helpers for card content (no database, no React).

/**
 * Trims user input (incl. the Japanese full-width space U+3000). Blank becomes null so
 * empty fields are stored as "no value". `undefined` stays `undefined` (= not provided).
 */
export function cleanOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Key for search and duplicate detection: NFKC unifies full-/half-width forms
 * (ＡＢＣ→ABC, ｶﾞ→ガ, full-width digits), whitespace runs collapse, Latin letters lowercase.
 * Hiragana and katakana stay distinct here (reading comparison handles that in Task 5.3).
 */
export function normalizeTerm(term: string): string {
  return term.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Typed text with plain quotes: the iOS keyboard types "smart" ones (I don’t, “so”), which
 * NFKC keeps, so text read by rules would not match the same words typed with ' and ".
 */
export function plainQuotes(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u201B\u2032\uFF07]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\uFF02]/g, '"');
}

// CJK ideographs (incl. extensions A and B and compatibility forms) plus the repeat mark 々.
const KANJI = /[\u3005\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2A6DF}]/u;

/** True if the text contains a kanji (so a learner may need its reading): 改札, 乗り換え, 𠮷. */
export function containsKanji(text: string): boolean {
  return KANJI.test(text);
}

/** Katakana to hiragana (カイサツ → かいさつ); everything else unchanged. ー stays ー. */
export function katakanaToHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/**
 * Key for matching what a learner types against card text: normalizeTerm (widths, spaces,
 * case) plus katakana folded into hiragana, so かいさつ finds カイサツ and ｶﾒﾗ finds かめら.
 */
export function searchKey(text: string): string {
  return katakanaToHiragana(normalizeTerm(text));
}
