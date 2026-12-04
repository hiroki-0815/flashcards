import { findDuplicates, isSameWord } from './duplicates';

const w = (term: string, reading: string | null = null) => ({ term, reading });

describe('isSameWord', () => {
  test('the same word matches', () => {
    expect(isSameWord(w('改札'), w('改札', 'かいさつ'))).toBe(true);
  });

  test('full-width, half-width, spaces and case do not hide a duplicate', () => {
    expect(isSameWord(w('ｶﾒﾗ'), w('カメラ'))).toBe(true);
    expect(isSameWord(w('  Ticket   Gate '), w('ticket gate'))).toBe(true);
    expect(isSameWord(w('ＡＢＣ'), w('abc'))).toBe(true);
  });

  test('hiragana and katakana spellings of a word match', () => {
    expect(isSameWord(w('かめら'), w('カメラ'))).toBe(true);
  });

  test('typing the reading of a saved kanji word matches it, and the other way round', () => {
    expect(isSameWord(w('かいさつ'), w('改札', 'かいさつ'))).toBe(true);
    expect(isSameWord(w('カイサツ'), w('改札', 'かいさつ'))).toBe(true);
    expect(isSameWord(w('改札', 'かいさつ'), w('かいさつ'))).toBe(true);
  });

  test('different words with the same reading do not match', () => {
    expect(isSameWord(w('橋', 'はし'), w('箸', 'はし'))).toBe(false);
  });

  test('a longer word containing the saved one is not a duplicate', () => {
    expect(isSameWord(w('改札口'), w('改札'))).toBe(false);
    expect(isSameWord(w('改'), w('改札'))).toBe(false);
  });

  test('an empty or blank word never matches, even a card with an empty reading', () => {
    expect(isSameWord(w(''), w('改札'))).toBe(false);
    expect(isSameWord(w('   '), w('', ''))).toBe(false);
    expect(isSameWord(w('改札', ''), w('', ''))).toBe(false);
  });

  test('an empty reading is not treated as a match', () => {
    expect(isSameWord(w('改札', ''), w('駅', ''))).toBe(false);
  });
});

describe('findDuplicates', () => {
  const cards = [
    { id: 'a', ...w('改札', 'かいさつ') },
    { id: 'b', ...w('駅', 'えき') },
    { id: 'c', ...w('かいさつ') },
  ];

  test('lists every matching card', () => {
    expect(findDuplicates(w('改札', 'かいさつ'), cards).map((c) => c.id)).toEqual(['a', 'c']);
  });

  test('before the reading is typed, only the same written word matches', () => {
    expect(findDuplicates(w('改札'), cards).map((c) => c.id)).toEqual(['a']);
  });

  test('the card being edited is not its own duplicate', () => {
    expect(findDuplicates(w('駅'), cards, 'b')).toEqual([]);
    expect(findDuplicates(w('改札', 'かいさつ'), cards, 'a').map((c) => c.id)).toEqual(['c']);
  });

  test('no cards, no duplicates', () => {
    expect(findDuplicates(w('改札'), [])).toEqual([]);
  });
});
