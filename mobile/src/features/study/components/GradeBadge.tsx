import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import type { ReviewGrade } from '../scheduler';

// Full class names (not built from strings) so Tailwind keeps them.
const STYLE: Record<ReviewGrade, string> = {
  again: 'border-danger text-danger',
  hard: 'border-gradeHard text-gradeHard',
  good: 'border-gradeGood text-gradeGood',
  easy: 'border-gradeEasy text-gradeEasy',
};

/** The learner's last answer for a card, as a small colored label (e.g. "Easy"). */
export function GradeBadge({ grade }: { grade: ReviewGrade }) {
  const { t } = useTranslation();
  const [border, text] = STYLE[grade].split(' ');
  return (
    <View
      testID="last-grade"
      accessible
      accessibilityLabel={t('study.lastAnswer', { grade: t(`study.grade.${grade}`) })}
      className={`rounded-full border px-2 py-0.5 ${border}`}
    >
      <Text className={`text-xs font-semibold ${text}`}>{t(`study.grade.${grade}`)}</Text>
    </View>
  );
}
