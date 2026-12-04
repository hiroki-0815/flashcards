// Romaji (modified Hepburn) for a Japanese reading in kana, computed on the device, so it
// works offline and always matches the reading. Word spaces come from the reading itself:
// AI example readings put a space between words ("けさ の あさやけ は"), which also lets a
// standalone は / へ be read as the particles wa / e. Without spaces it is one word.
import { katakanaToHiragana } from './text';

// prettier-ignore
const BASIC: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', を: 'o',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
};

// Two-kana sounds, mostly from loanwords (ファ, ティ, シェ).
// prettier-ignore
const PAIRS: Record<string, string> = {
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo', しぇ: 'she', じぇ: 'je', ちぇ: 'che', つぁ: 'tsa',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
};
// きゃ, しゅ, ちょ…: the い-row kana without its vowel, plus ya/yu/yo (shi → sha, ki → kya).
for (const base of 'きしちにひみりぎじぢびぴ') {
  const romaji = BASIC[base];
  const stem = /^(sh|ch|j)/.test(romaji) ? romaji.slice(0, -1) : `${romaji.slice(0, -1)}y`;
  PAIRS[`${base}ゃ`] = `${stem}a`;
  PAIRS[`${base}ゅ`] = `${stem}u`;
  PAIRS[`${base}ょ`] = `${stem}o`;
}

// prettier-ignore
const PUNCTUATION: Record<string, string> = {
  '。': '. ', '、': ', ', '！': '! ', '？': '? ', '.': '. ', ',': ', ', '!': '! ', '?': '? ',
  ' ': ' ', '　': ' ', '・': ' ',
};
const ENDS_SENTENCE = /[。！？.!?]/;
const PARTICLES: Record<string, string> = { は: 'wa', へ: 'e' };

const MACRON: Record<string, string> = { a: 'ā', u: 'ū', e: 'ē', o: 'ō', i: 'ī' };

type Token = { romaji: string; sound: boolean } | 'っ' | 'ん' | 'ー';

/**
 * Romaji for a kana reading (hiragana or katakana, also half-width; sentences with 。、！？
 * too). null when there is nothing to show or the text is not all kana (e.g. has kanji).
 */
export function toRomaji(reading: string): string | null {
  const kana = katakanaToHiragana(reading.normalize('NFKC')).trim();
  if (!kana) return null;

  // 1. Split into sounds. っ, ん and ー are resolved against their neighbours below.
  const tokens: Token[] = [];
  for (let i = 0; i < kana.length; i++) {
    const ch = kana[i];
    const pair = PAIRS[kana.slice(i, i + 2)];
    // は / へ standing alone between a space and a space or punctuation: a particle.
    const alone = i > 0 && /\s/.test(kana[i - 1]) && (i + 1 === kana.length || PUNCTUATION[kana[i + 1]]);
    if (pair) {
      tokens.push({ romaji: pair, sound: true });
      i++;
    } else if (PARTICLES[ch] && alone) tokens.push({ romaji: PARTICLES[ch], sound: true });
    else if (ch === 'っ' || ch === 'ん' || ch === 'ー') tokens.push(ch);
    else if (BASIC[ch]) tokens.push({ romaji: BASIC[ch], sound: true });
    else if (PUNCTUATION[ch]) tokens.push({ romaji: PUNCTUATION[ch], sound: false });
    else return null; // kanji, Latin letters, digits…: not a kana reading
  }
  if (!tokens.some((t) => t === 'ん' || (typeof t === 'object' && t.sound))) return null;

  // 2. Write it out left to right.
  let out = '';
  let prevVowel: string | undefined; // the vowel just written, for long vowels
  tokens.forEach((token, i) => {
    const next = tokens[i + 1];
    const nextSound = typeof next === 'object' && next.sound ? next.romaji : '';
    if (token === 'ー') {
      if (prevVowel) out = out.slice(0, -1) + MACRON[prevVowel];
      prevVowel = undefined;
    } else if (token === 'っ') {
      // Doubles the next consonant: きって kitte, ざっし zasshi, まっちゃ matcha.
      if (/^[^aiueo]/.test(nextSound)) out += nextSound.startsWith('ch') ? 't' : nextSound[0];
      prevVowel = undefined;
    } else if (token === 'ん') {
      // n' before a vowel or y: きんえん kin'en, こんや kon'ya.
      out += /^[aiueoy]/.test(nextSound) ? "n'" : 'n';
      prevVowel = undefined;
    } else if (token.sound && /^[aiueo]$/.test(token.romaji) && prevVowel) {
      // Long vowels: aa, uu, ee, oo and ou become ā, ū, ē, ō; ii and ei stay as written.
      const v = token.romaji;
      const long = (v === prevVowel && v !== 'i') || (prevVowel === 'o' && v === 'u');
      out = long ? out.slice(0, -1) + MACRON[prevVowel] : out + v;
      prevVowel = undefined; // a third vowel starts a new syllable
    } else {
      out += token.romaji;
      prevVowel = token.sound ? token.romaji.match(/[aiueo]$/)?.[0] : undefined;
    }
  });

  let romaji = out.replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
  // Sentences start with a capital letter (Kesa no asayake…); single words stay lowercase.
  if (ENDS_SENTENCE.test(kana)) {
    romaji = romaji.replace(/(^|[.!?]\s+)([a-zāīūēō])/g, (_m, start: string, c: string) => start + c.toUpperCase());
  }
  return romaji;
}
