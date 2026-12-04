import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';

import type { LearningLanguage } from '@/lib/languages';
import { speak } from '@/lib/speech';
import colors from '@/theme/colors';

/** A speaker icon that reads `text` aloud in the learning language's voice. */
export function SpeakButton({
  text,
  language,
  size = 'large',
}: {
  text: string;
  language: LearningLanguage;
  size?: 'large' | 'small';
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={() => void speak(text, language)}
      hitSlop={12}
      accessibilityRole="button"
      // Explicit label: the icon glyph would otherwise be read as part of the name.
      accessibilityLabel={t('common.speak', { text })}
      className={`items-center justify-center rounded-full bg-field active:opacity-60 ${
        size === 'large' ? 'h-11 w-11' : 'h-8 w-8'
      }`}
    >
      <Ionicons name="volume-high" size={size === 'large' ? 22 : 16} color={colors.ink} />
    </Pressable>
  );
}
