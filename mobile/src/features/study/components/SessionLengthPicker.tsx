import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { SESSION_MINUTES_CHOICES } from '@/features/settings/settingsService';
import { useSettings } from '@/features/settings/useSettings';

/** 3 min · 5 min · 10 min · No limit: how long the next session lasts (remembered). */
export function SessionLengthPicker() {
  const { t } = useTranslation();
  const { sessionMinutes, chooseSessionMinutes } = useSettings();
  return (
    <View className="gap-2">
      <Text className="text-center text-sm text-inkMuted">{t('study.sessionLength')}</Text>
      <View accessibilityRole="radiogroup" className="flex-row gap-2">
        {SESSION_MINUTES_CHOICES.map((minutes) => {
          const selected = minutes === sessionMinutes;
          return (
            <Pressable
              key={minutes ?? 'none'}
              onPress={() => chooseSessionMinutes(minutes)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              className={`flex-1 items-center rounded-full py-2.5 active:opacity-80 ${
                selected ? 'bg-ink' : 'border border-line bg-surface'
              }`}
            >
              <Text className={`text-base font-semibold ${selected ? 'text-surface' : 'text-ink'}`}>
                {minutes === null ? t('study.noLimit') : t('study.minutes', { count: minutes })}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
