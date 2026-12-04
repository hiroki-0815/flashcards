// Reading words aloud with the phone's built-in voices (offline, no account or key).
import { setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';

import { LANGUAGE_PROFILES, type LearningLanguage } from './languages';

type Voice = { identifier: string; language: string; quality: string };

/**
 * The best installed voice for a language: an exact match (ja-JP) before another region of
 * the same language (en-GB for en-US), and an Enhanced voice (downloaded in iOS Settings)
 * before the default one. undefined: let the system choose by language.
 */
export function pickVoice(voices: readonly Voice[], languageTag: string): string | undefined {
  const tag = languageTag.toLowerCase();
  const base = tag.split('-')[0];
  const score = (v: Voice) => {
    const lang = v.language.toLowerCase().replace('_', '-');
    const match = lang === tag ? 2 : lang.split('-')[0] === base ? 1 : 0;
    if (match === 0) return 0;
    return match * 10 + (v.quality === 'Enhanced' ? 1 : 0);
  };
  let best: Voice | undefined;
  for (const voice of voices) {
    if (score(voice) > (best ? score(best) : 0)) best = voice;
  }
  return best?.identifier;
}

/**
 * What to say for a word: its reading when the language has one (かいさつ for 改札, so a
 * kanji word is never read wrong), otherwise the word itself.
 */
export function spokenForm(term: string, reading: string | null, language: LearningLanguage) {
  return LANGUAGE_PROFILES[language].reading && reading?.trim() ? reading.trim() : term;
}

let voices: Promise<Voice[]> | null = null;
let audioReady: Promise<void> | null = null;

/**
 * Says `text` in a learning language's voice, cutting off anything still being said.
 * Plays even with the iPhone's silent switch on (like a video): the learner tapped the
 * speaker on purpose. Never throws: speech is a nice-to-have.
 */
export async function speak(text: string, language: LearningLanguage) {
  const trimmed = text.trim();
  if (!trimmed) return;
  try {
    audioReady ??= setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    voices ??= Speech.getAvailableVoicesAsync().catch(() => []);
    const [installed] = await Promise.all([voices, audioReady]);
    const languageTag = LANGUAGE_PROFILES[language].speechLanguage;
    await Speech.stop();
    Speech.speak(trimmed, {
      language: languageTag,
      voice: pickVoice(installed, languageTag),
      // Slightly slower than normal: easier to catch for a learner.
      rate: 0.9,
      useApplicationAudioSession: true,
    });
  } catch {
    // No voice, or speech unavailable: stay quiet rather than interrupt studying.
  }
}
