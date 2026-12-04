import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { resumeStudy } from '../studyLinks';
import { useResumableSession } from '../useSessionRun';

/** "Continue where you left off" after an interrupted session (same day only). */
export function ResumeBanner() {
  const { t } = useTranslation();
  const { resumable, discard } = useResumableSession();
  if (!resumable) return null;
  return (
    <View testID="resume-banner" className="gap-3 rounded-2xl bg-surface p-4">
      <View className="gap-0.5">
        <Text className="text-lg font-semibold text-ink">{t('study.resumeTitle')}</Text>
        <Text className="text-base text-inkMuted">
          {t('study.cardsLeft', { count: resumable.cardsLeft })}
        </Text>
      </View>
      <View className="flex-row gap-3">
        <Pressable
          onPress={() => discard(resumable.id)}
          accessibilityRole="button"
          className="flex-1 items-center rounded-xl border border-line py-3 active:opacity-80"
        >
          <Text className="text-base font-semibold text-ink">{t('study.discard')}</Text>
        </Pressable>
        <Pressable
          onPress={() => resumeStudy(resumable.id)}
          accessibilityRole="button"
          className="flex-[2] items-center rounded-xl bg-ink py-3 active:opacity-80"
        >
          <Text className="text-base font-semibold text-surface">{t('study.continue')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
