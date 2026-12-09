// Dictionary integrity: catches untranslated, empty or broken strings before users see them.
import { en } from './locales/en';
import { ja } from './locales/ja';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const enStrings = flatten(en);
const jaStrings = flatten(ja);

/** English `x_one` has no Japanese counterpart (Japanese has no plural forms). */
const japaneseKeyFor = (enKey: string) => enKey.replace(/_one$/, '_other');

const placeholders = (text: string) =>
  [...text.matchAll(/{{\s*([\w.]+)\s*}}/g)].map((m) => m[1]).sort();

const JAPANESE_CHARACTER = /[぀-ヿ㐀-鿿ｦ-ﾟ]/;
/** Japanese strings that legitimately contain no Japanese characters (e.g. "OK"). */
const ALLOWED_WITHOUT_JAPANESE = new Set<string>([
  // "3 / 12": numbers only, written the same way in Japanese apps.
  'study.progress',
  // "、": the Japanese list comma (punctuation, not kana or kanji).
  'coach.listSeparator',
  'planCoach.listSeparator',
  // "90%": a percentage, written the same way in Japanese.
  'coach.factPercent',
  'outlook.targetOption',
  'planCoach.cardTargetOption',
]);

describe('translations', () => {
  test('every English text has a Japanese translation', () => {
    const missing = [...enStrings.keys()].filter((k) => !jaStrings.has(japaneseKeyFor(k)));
    expect(missing).toEqual([]);
  });

  test('Japanese has no keys that English lacks (leftovers from renamed or deleted text)', () => {
    const expected = new Set([...enStrings.keys()].map(japaneseKeyFor));
    expect([...jaStrings.keys()].filter((k) => !expected.has(k))).toEqual([]);
  });

  test('no text is empty or only spaces', () => {
    const blank = [...enStrings, ...jaStrings].filter(([, v]) => v.trim() === '').map(([k]) => k);
    expect(blank).toEqual([]);
  });

  test('placeholders like {{count}} are identical in both languages (none renamed or lost)', () => {
    const mismatched = [...enStrings]
      .filter(([k, v]) => {
        const jaText = jaStrings.get(japaneseKeyFor(k));
        return jaText !== undefined && placeholders(jaText).join() !== placeholders(v).join();
      })
      .map(([k]) => k);
    expect(mismatched).toEqual([]);
  });

  test('Japanese text is actually Japanese (catches English copied in by mistake)', () => {
    const untranslated = [...jaStrings]
      .filter(([k, v]) => !ALLOWED_WITHOUT_JAPANESE.has(k) && !JAPANESE_CHARACTER.test(v))
      .map(([k]) => k);
    expect(untranslated).toEqual([]);
  });
});
