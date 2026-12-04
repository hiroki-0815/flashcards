// Romaji (modified Hepburn) from a kana reading. Expected values follow the Hepburn rules:
// macrons for long vowels (ii and ei stay), n' before vowels and y, doubled consonants, tch,
// particles は/へ as wa/e when written as separate words, sentences capitalized.
import { toRomaji } from './romaji';

test.each([
  ['かいさつ', 'kaisatsu'],
  ['すし', 'sushi'],
  ['ふじさん', 'fujisan'],
  ['ちず', 'chizu'],
  ['つくえ', 'tsukue'],
  ['ほんをよむ', "hon'oyomu"],
])('basic kana: %s → %s', (kana, romaji) => {
  expect(toRomaji(kana)).toBe(romaji);
});

test.each([
  ['きょう', 'kyō'],
  ['しゃしん', 'shashin'],
  ['ちゅうい', 'chūi'],
  ['じゅぎょう', 'jugyō'],
  ['りょこう', 'ryokō'],
])('contracted sounds (きょ, しゃ, じゅ…): %s → %s', (kana, romaji) => {
  expect(toRomaji(kana)).toBe(romaji);
});

test.each([
  ['とうきょう', 'tōkyō'],
  ['おおきい', 'ōkii'],
  ['おかあさん', 'okāsan'],
  ['くうき', 'kūki'],
  ['おねえさん', 'onēsan'],
  ['せんせい', 'sensei'],
  ['コーヒー', 'kōhī'],
  ['スーパー', 'sūpā'],
])('long vowels: %s → %s', (kana, romaji) => {
  expect(toRomaji(kana)).toBe(romaji);
});

test.each([
  ['きって', 'kitte'],
  ['ざっし', 'zasshi'],
  ['まっちゃ', 'matcha'],
  ['みっつ', 'mittsu'],
])('small っ doubles the next consonant: %s → %s', (kana, romaji) => {
  expect(toRomaji(kana)).toBe(romaji);
});

test.each([
  ['しんぶん', 'shinbun'],
  ['きんえん', "kin'en"],
  ['こんや', "kon'ya"],
])('ん is n, and n\' before a vowel or y: %s → %s', (kana, romaji) => {
  expect(toRomaji(kana)).toBe(romaji);
});

test('katakana, half-width katakana and loanword sounds', () => {
  expect(toRomaji('カメラ')).toBe('kamera');
  expect(toRomaji('ｶﾒﾗ')).toBe('kamera');
  expect(toRomaji('ファイル')).toBe('fairu');
  expect(toRomaji('パーティー')).toBe('pātī');
});

describe('sentences', () => {
  test('words keep the spaces of the reading; は and へ as separate words are wa and e', () => {
    expect(toRomaji('けさ の あさやけ は とても きれい だった。')).toBe(
      'Kesa no asayake wa totemo kirei datta.',
    );
    expect(toRomaji('がっこう へ いく。')).toBe('Gakkō e iku.');
  });

  test('a comma keeps its place; long vowels are not joined across a space', () => {
    expect(toRomaji('あさやけ が みえる から、 きょう は はれそう だ。')).toBe(
      'Asayake ga mieru kara, kyō wa haresō da.',
    );
    expect(toRomaji('この う')).toBe('kono u');
  });

  test('は and へ inside a word stay ha and he', () => {
    expect(toRomaji('はな は へや に ある。')).toBe('Hana wa heya ni aru.');
    expect(toRomaji('はは は げんき。')).toBe('Haha wa genki.');
  });

  test('each sentence starts with a capital letter, also after ? and !', () => {
    expect(toRomaji('はい。 そう です か？ おおきい！')).toBe('Hai. Sō desu ka? Ōkii!');
  });

  test('a space the reading has before punctuation is dropped', () => {
    expect(toRomaji('そう です 。 はい 、 どうぞ ！')).toBe('Sō desu. Hai, dōzo!');
  });

  test('a reading without spaces still works, as one word', () => {
    expect(toRomaji('はい、そうです。')).toBe('Hai, sōdesu.');
  });

  test('a single word (no sentence punctuation) stays lowercase', () => {
    expect(toRomaji('おおさか')).toBe('ōsaka');
  });
});

test('spaces around the reading are ignored', () => {
  expect(toRomaji('  すし ')).toBe('sushi');
});

test.each([[''], ['   '], ['改札'], ['かい札'], ['kaisatsu'], ['ー'], ['。'], ['3じ']])(
  'nothing to show for %j (empty, kanji, Latin letters, digits or marks only)',
  (text) => {
    expect(toRomaji(text)).toBeNull();
  },
);
