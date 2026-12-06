import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';

import { openFinalCheck } from '@/features/study/studyLinks';
import { now } from '@/lib/clock';

import { finalCheckOpen } from '../finalCheckService';
import type { GoalProgress } from '../goalService';
import { useFinalCheckResult } from '../useGoals';

/** The goal's final check: its result once done, or the button to start it near the deadline. */
export function FinalCheckSection({ progress }: { progress: GoalProgress }) {
  const { t } = useTranslation();
  const { goal, placesGone, counts } = progress;
  const result = useFinalCheckResult(goal.finalCheck ? goal.id : null);
  if (result?.finished) {
    return (
      <Text testID="goal-final-result" className="text-base font-semibold text-ink">
        {t('goals.finalResult', { recalled: result.recalled, count: result.total })}
      </Text>
    );
  }
  if (!finalCheckOpen(goal, now()) || placesGone || counts.total === 0) return null;
  return (
    <Pressable
      onPress={() => openFinalCheck(goal.id)}
      accessibilityRole="button"
      className="items-center rounded-xl bg-ink py-3 active:opacity-80"
    >
      <Text className="text-base font-semibold text-surface">
        {t('goals.startFinalCheck', { count: counts.total })}
      </Text>
    </Pressable>
  );
}
