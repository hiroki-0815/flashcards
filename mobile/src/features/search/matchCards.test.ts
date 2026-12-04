// Task 5.1: what a search finds, and in which order. Requirements: docs/development-plan.md
// (search across term, reading and meaning) and Japanese input habits.
import { matchCards, type Searchable } from './matchCards';

let n = 0;
const card = (
  term: string,
  reading: string | null = null,
  meaning: string | null = null,
  day = 1,
) =>
  ({
    id: `c${n++}`,
    term,
    reading,
    meaning,
    createdAt: new Date(2026, 11, day),
  }) satisfies Searchable;
const terms = (cards: Searchable[]) => cards.map((c) => c.term);

const kaisatsu = card('改札', 'かいさつ', 'ticket gate');
const eki = card('駅', 'えき', 'station');
const camera = card('カメラ', null, 'camera');
const norikae = card('乗り換え', 'のりかえ', 'transfer (between trains)');
const library = [kaisatsu, eki, camera, norikae];

test('finds a card by its word, its reading or its meaning', () => {
  expect(terms(matchCards(library, '改札'))).toEqual(['改札']);
  expect(terms(matchCards(library, 'えき'))).toEqual(['駅']);
  expect(terms(matchCards(library, 'gate'))).toEqual(['改札']);
});

test('part of a word is enough', () => {
  expect(terms(matchCards(library, '乗り'))).toEqual(['乗り換え']);
  expect(terms(matchCards(library, 'trans'))).toEqual(['乗り換え']);
});

test('hiragana finds katakana and katakana finds hiragana', () => {
  expect(terms(matchCards(library, 'かめら'))).toEqual(['カメラ']);
  expect(terms(matchCards(library, 'カイサツ'))).toEqual(['改札']);
});

test('half-width katakana and full-width letters are found too', () => {
  expect(terms(matchCards(library, 'ｶﾒﾗ'))).toEqual(['カメラ']);
  expect(terms(matchCards(library, 'ＧＡＴＥ'))).toEqual(['改札']);
});

test('upper or lower case does not matter', () => {
  expect(terms(matchCards(library, 'Station'))).toEqual(['駅']);
});

test('several words must all match (narrowing), in any field', () => {
  expect(terms(matchCards(library, 'ticket gate'))).toEqual(['改札']);
  expect(terms(matchCards(library, 'gate かいさつ'))).toEqual(['改札']);
  expect(terms(matchCards(library, 'ticket station'))).toEqual([]);
});

test('Japanese full-width spaces separate words too', () => {
  expect(terms(matchCards(library, 'ticket　gate'))).toEqual(['改札']);
});

test('a blank search shows nothing (not the whole library)', () => {
  expect(matchCards(library, '')).toEqual([]);
  expect(matchCards(library, '  　 ')).toEqual([]);
});

test('nothing matching gives an empty list', () => {
  expect(matchCards(library, '電車')).toEqual([]);
});

test('an exact word comes first, then words starting with it, then anything containing it', () => {
  const cards = [
    card('駅員', 'えきいん', 'station staff', 3),
    card('東京駅', 'とうきょうえき', 'Tokyo Station', 4),
    card('駅', 'えき', 'station', 1),
  ];
  expect(terms(matchCards(cards, '駅'))).toEqual(['駅', '駅員', '東京駅']);
  expect(terms(matchCards(cards, 'えき'))).toEqual(['駅', '駅員', '東京駅']);
});

test('a reading matching exactly counts as an exact match', () => {
  const cards = [card('駅前', 'えきまえ', null, 5), card('駅', 'えき', null, 1)];
  expect(terms(matchCards(cards, 'エキ'))).toEqual(['駅', '駅前']);
});

test('among equal matches, newer cards come first', () => {
  const cards = [
    card('切符売り場', null, null, 1),
    card('切符', null, null, 3),
    card('切符入れ', null, null, 2),
  ];
  expect(terms(matchCards(cards, 'きっぷ'))).toEqual([]); // no reading: the kanji are not guessed
  expect(terms(matchCards(cards, '切符'))).toEqual(['切符', '切符入れ', '切符売り場']);
});

test('a match in the meaning only ranks after matches in the word', () => {
  const cards = [card('ホーム', null, 'platform (station)', 9), card('station', null, null, 1)];
  expect(terms(matchCards(cards, 'station'))).toEqual(['station', 'ホーム']);
});

test('the long vowel mark ー is kept: ホーム is not found by ほむ', () => {
  const home = [card('ホーム')];
  expect(terms(matchCards(home, 'ほーむ'))).toEqual(['ホーム']);
  expect(matchCards(home, 'ほむ')).toEqual([]);
});

test('a match never runs across two fields (the end of the word into its reading)', () => {
  expect(matchCards(library, '札か')).toEqual([]); // 改札 + かいさつ
  expect(matchCards(library, 'つticket')).toEqual([]); // かいさつ + ticket gate
});
