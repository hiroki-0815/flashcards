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
