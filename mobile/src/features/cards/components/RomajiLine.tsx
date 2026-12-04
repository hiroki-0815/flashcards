import { Text } from 'react-native';

import { LANGUAGE_PROFILES, type LearningLanguage } from '@/lib/languages';

type Props = {
  /** The word or example sentence. */
  text: string;
  /** Its kana reading, if any. */
  reading: string | null;
  language: LearningLanguage;
  /** Tailwind classes for size and alignment where it is shown. */
  className?: string;
};

/**
 * Romaji under a Japanese reading or example sentence ("Kesa no asayake wa…"). Nothing for
 * other languages or when there is no kana reading.
 */
export function RomajiLine({ text, reading, language, className = '' }: Props) {
  const romaji = LANGUAGE_PROFILES[language].romaji?.(text, reading);
  if (!romaji) return null;
  return (
    <Text testID="romaji" selectable className={`text-inkMuted ${className}`}>
      {romaji}
    </Text>
  );
}
