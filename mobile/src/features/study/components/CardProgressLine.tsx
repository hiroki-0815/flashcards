import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { useCardProgress, useLastGrades } from '../useGrading';

/** How often the learner tried to memorize the card: "Tried 5 times · Forgot 1 time". */
export function CardProgressLine({ cardId }: { cardId: string }) {
  const { t } = useTranslation();
  const { reps, lapses } = useCardProgress(cardId);
  const lastGrade = useLastGrades().get(cardId);
  const parts =
    reps === 0 ? [t('cardDetail.notStudied')] : [t('cardDetail.tried', { count: reps })];
  if (lapses > 0) parts.push(t('cardDetail.forgot', { count: lapses }));
  if (lastGrade) parts.push(t('study.lastAnswer', { grade: t(`study.grade.${lastGrade}`) }));
  return (
    <Text testID="card-progress" className="text-base text-inkMuted">
      {parts.join(' · ')}
    </Text>
  );
}
