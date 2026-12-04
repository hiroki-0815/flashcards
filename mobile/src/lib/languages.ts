// Everything that differs between learning languages, in one place. To add a language:
// see "Adding a learning language" in docs/development-plan.md. The Record types below make
// the typecheck fail until every language has an entry.
import { LEARNING_LANGUAGES, type LearningLanguage } from '@/db/schema';

import type { AppLanguage } from './i18n/resolveLanguage';
import { toRomaji } from './romaji';
import { containsKanji } from './text';

export { LEARNING_LANGUAGES, type LearningLanguage };

/** Each language's name in itself: the same on every screen, so speakers find their own. */
export const NATIVE_NAMES: Record<LearningLanguage | AppLanguage, string> = {
  ja: '日本語',
  en: 'English',
};

export type LanguageProfile = {
  nativeName: string;
  /**
   * The card's Reading field, or null if the language has none. `openFor(term)`: show the
   * field open for this word; otherwise it waits behind "+ Add reading".
   */
  reading: { openFor: (term: string) => boolean } | null;
  /** Voice language for reading words aloud (IETF tag, as iOS names its voices). */
  speechLanguage: string;
  /** Romaji shown under the reading and example sentences, or null if the language has none. */
  romaji: ((text: string, reading: string | null) => string | null) | null;
};

/** From the reading, or from the word itself when it is all kana (カメラ). */
const japaneseRomaji = (text: string, reading: string | null) => toRomaji(reading?.trim() || text);

export const LANGUAGE_PROFILES: Record<LearningLanguage, LanguageProfile> = {
  // Kana-only words (カメラ, ありがとう) are their own reading; kanji words need one.
  ja: {
    nativeName: NATIVE_NAMES.ja,
    reading: { openFor: containsKanji },
    speechLanguage: 'ja-JP',
    romaji: japaneseRomaji,
  },
  en: {
    nativeName: NATIVE_NAMES.en,
    reading: null,
    speechLanguage: 'en-US',
    romaji: null,
  },
};
