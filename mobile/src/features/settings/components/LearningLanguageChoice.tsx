import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { LearningLanguage } from '@/db/schema';

import { useSettings } from '../useSettings';

/** First launch: "What are you learning?" Two equal choices, nothing preselected. */
export function LearningLanguageChoice() {
  const { t } = useTranslation();
  const { chooseLearningLanguage } = useSettings();

  const choices: { value: LearningLanguage; name: string; description: string }[] = [
    { value: 'ja', name: t('settings.languageJapanese'), description: t('welcome.learnJapanese') },
    { value: 'en', name: t('settings.languageEnglish'), description: t('welcome.learnEnglish') },
  ];

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <View className="flex-1 justify-center gap-10 px-6">
        <View className="gap-2">
          <Text accessibilityRole="header" className="text-center text-3xl font-bold text-ink">
            {t('welcome.title')}
          </Text>
          <Text className="text-center text-base text-inkMuted">{t('welcome.hint')}</Text>
        </View>
        <View className="flex-row gap-4">
          {choices.map((choice) => (
            <Pressable
              key={choice.value}
              onPress={() => chooseLearningLanguage(choice.value)}
              accessibilityRole="button"
              accessibilityLabel={choice.name}
              accessibilityHint={choice.description}
              className="flex-1 items-center gap-2 rounded-2xl border-2 border-line px-3 py-8 active:bg-field"
            >
              <Text className="text-2xl font-bold text-ink">{choice.name}</Text>
              <Text className="text-center text-sm text-inkMuted">{choice.description}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}
