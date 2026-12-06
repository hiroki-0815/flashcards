import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { showToast } from '@/lib/toast';

import { MINUTE_CHOICES } from '../goalChoices';
import { useGoalActions } from '../useGoals';

/**
 * "Continue learning" after an ordinary goal's deadline. A goal with a daily time continues with
 * it in one tap; without one, the tap asks how much time the learner has (the same choices as
 * the Study Coach) and continues with the answer.
 */
export function ContinueLearning({
  minutesPerDay,
  primary = false,
}: {
  minutesPerDay: number | null;
  /** The main action of its screen (dark); otherwise one of several (light). */
  primary?: boolean;
}) {
  const { t } = useTranslation();
  const { continueLearning } = useGoalActions();
  const [asking, setAsking] = useState(false);
  const go = (minutes: number) => {
    continueLearning(minutes);
    showToast(t('goals.continued', { minutes }));
  };
  const hint =
    minutesPerDay === null
      ? t('goals.continueHintAsk')
      : t('goals.continueHint', { minutes: minutesPerDay });

  if (asking) {
    return (
      <View testID="continue-minutes" className="gap-2 rounded-xl bg-field px-3 py-3">
        <Text className="text-base font-semibold text-ink">{t('goals.continueAsk')}</Text>
        <View className="flex-row flex-wrap gap-2">
          {MINUTE_CHOICES.filter((m) => m !== null).map((m) => (
            <Chip
              key={m}
              role="button"
              label={t('goals.minutesOption', { minutes: m })}
              selected={false}
              onPress={() => go(m)}
            />
          ))}
        </View>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => (minutesPerDay === null ? setAsking(true) : go(minutesPerDay))}
      accessibilityRole="button"
      accessibilityHint={hint}
      className={`items-center gap-0.5 rounded-xl px-3 active:opacity-70 ${primary ? 'bg-ink py-3.5' : 'bg-field py-3'}`}
    >
      <Text className={`text-base font-semibold ${primary ? 'text-surface' : 'text-ink'}`}>
        {t('goals.continueLearning')}
      </Text>
      <Text className={`text-center text-sm ${primary ? 'text-surface' : 'text-inkMuted'}`}>
        {hint}
      </Text>
    </Pressable>
  );
}
