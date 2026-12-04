import { cleanOptionalText, containsKanji, normalizeTerm, searchKey } from './text';

describe('normalizeTerm (search and duplicate key)', () => {
  test('full-width Latin letters and digits match their half-width forms', () => {
    expect(normalizeTerm('ＪＲ１２３')).toBe(normalizeTerm('JR123'));
  });

  test('half-width katakana matches full-width katakana, including voiced marks', () => {
    expect(normalizeTerm('ｶﾞｲｺｸｼﾞﾝ')).toBe('ガイコクジン');
  });

  test('upper- and lower-case Latin letters match', () => {
    expect(normalizeTerm('OK')).toBe(normalizeTerm('ok'));
  });

  test('surrounding spaces (ASCII and Japanese full-width) are ignored', () => {
    expect(normalizeTerm('　 駅 　')).toBe('駅');
  });

  test('runs of spaces inside an expression count as one space', () => {
    expect(normalizeTerm('お 疲れ　　様')).toBe('お 疲れ 様');
  });

  test('hiragana and katakana stay different (they can be different words)', () => {
    expect(normalizeTerm('かき')).not.toBe(normalizeTerm('カキ'));
  });

  test('kanji are kept as written', () => {
    expect(normalizeTerm('乗り換え')).toBe('乗り換え');
  });
});

describe('cleanOptionalText', () => {
  test('blank input (incl. full-width spaces) becomes null', () => {
    expect(cleanOptionalText(' 　 ')).toBeNull();
  });

  test('"not provided" (undefined) is kept distinct from "cleared" (null)', () => {
    expect(cleanOptionalText(undefined)).toBeUndefined();
    expect(cleanOptionalText(null)).toBeNull();
  });

  test('text is trimmed but otherwise unchanged', () => {
    expect(cleanOptionalText('  ticket gate　')).toBe('ticket gate');
  });
});

describe('containsKanji (does a Japanese word need a reading?)', () => {
  test.each(['改札', '乗り換え', '駅前', '人々', '𠮷野家', 'JR線'])('%s has kanji', (text) => {
    expect(containsKanji(text)).toBe(true);
  });

  test.each(['カメラ', 'ありがとう', 'ｶﾒﾗ', 'ＪＲ', 'OK', 'ticket gate', '123', '', '・ー〜！'])(
    '"%s" has no kanji',
    (text) => {
      expect(containsKanji(text)).toBe(false);
    },
  );
});

describe('searchKey', () => {
  test('folds katakana (full and half width) into hiragana', () => {
    expect(searchKey('カイサツ')).toBe('かいさつ');
    expect(searchKey('ｶﾞｲﾄﾞ')).toBe('がいど');
    expect(searchKey('ヴァ')).toBe('ゔぁ');
  });

  test('keeps kanji, the long vowel mark and Latin text (lowercased)', () => {
    expect(searchKey('改札 ホーム JR')).toBe('改札 ほーむ jr');
  });
});
