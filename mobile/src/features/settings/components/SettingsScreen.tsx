import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { usePingServer } from '@/features/account/usePingServer';
import { useTestReminder } from '@/features/goals/useReminders';
import { isAppError } from '@/lib/errors';
import {
  LANGUAGE_PROFILES,
  LEARNING_LANGUAGES,
  NATIVE_NAMES,
  type LearningLanguage,
} from '@/lib/languages';
import { showToast } from '@/lib/toast';
import colors from '@/theme/colors';

import {
  SESSION_MINUTES_CHOICES,
  type AppLanguageChoice,
  type MemoryTarget,
  type SessionMinutes,
} from '../settingsService';
import { useSettings } from '../useSettings';

type Choice<T> = { value: T; label: string };

/** A titled group of rows where exactly one (or none yet) is checked, iOS-settings style. */
function ChoiceSection<T extends string>({
  testID,
  title,
  hint,
  choices,
  selected,
  onSelect,
}: {
  testID: string;
  title: string;
  hint?: string;
  choices: Choice<T>[];
  selected: T | null;
  onSelect: (value: T) => void;
}) {
  return (
    <View testID={testID} className="gap-2">
      <Text
        accessibilityRole="header"
        className="px-5 text-sm font-semibold uppercase text-inkMuted"
      >
        {title}
      </Text>
      <View className="mx-4 overflow-hidden rounded-xl bg-surface">
        {choices.map((choice, index) => (
          <Pressable
            key={choice.value}
            onPress={() => onSelect(choice.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: choice.value === selected }}
            accessibilityLabel={choice.label}
            className={`flex-row items-center px-4 py-3.5 active:bg-field ${index > 0 ? 'border-t border-line' : ''}`}
          >
            <Text className="flex-1 text-lg text-ink">{choice.label}</Text>
            {choice.value === selected ? (
              <Ionicons name="checkmark" size={22} color={colors.ink} />
            ) : null}
          </Pressable>
        ))}
      </View>
      {hint ? <Text className="px-5 text-sm text-inkMuted">{hint}</Text> : null}
    </View>
  );
}

/** Session lengths as choice values ('until' = until done). */
const sessionValue = (minutes: SessionMinutes) => (minutes === null ? 'until' : String(minutes));

export function SettingsScreen() {
  const { t } = useTranslation();
  const {
    learningLanguage,
    appLanguage,
    chooseLearningLanguage,
    chooseAppLanguage,
    memoryTarget,
    chooseMemoryTarget,
    sessionMinutes,
    chooseSessionMinutes,
    resetLearningLanguage,
    loadSamples,
    deleteEverything,
  } = useSettings();
  const pingServer = usePingServer();
  const sendTestReminder = useTestReminder();

  // Development only: a real reminder in 10 seconds (lock the phone to see the banner).
  const testReminder = async () => {
    const sent = await sendTestReminder();
    showToast(
      sent ? 'DEV: reminder in 10 s – lock the phone' : 'DEV: notifications are not allowed',
    );
  };

  // Development only: proves the app reaches the backend as a signed-in device (6.3).
  const checkServer = async () => {
    try {
      const result = await pingServer();
      showToast(
        `Server OK · ${result.anonymous ? 'anonymous' : 'account'} · Gemini key ${result.geminiConfigured ? 'set' : 'missing'}`,
      );
    } catch (e) {
      showToast(isAppError(e) ? t(`errors.${e.code}`) : t('common.unexpectedError'));
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-field"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-8 py-6"
    >
      <ChoiceSection<LearningLanguage>
        testID="settings-learning"
        title={t('settings.learningTitle')}
        hint={t('settings.learningHint')}
        choices={LEARNING_LANGUAGES.map((code) => ({
          value: code,
          label: LANGUAGE_PROFILES[code].nativeName,
        }))}
        selected={learningLanguage}
        onSelect={chooseLearningLanguage}
      />
      <ChoiceSection<AppLanguageChoice>
        testID="settings-app-language"
        title={t('settings.appLanguageTitle')}
        choices={[
          { value: 'system', label: t('settings.appLanguageSystem') },
          { value: 'en', label: NATIVE_NAMES.en },
          { value: 'ja', label: NATIVE_NAMES.ja },
        ]}
        selected={appLanguage}
        onSelect={chooseAppLanguage}
      />
      <ChoiceSection<string>
        testID="settings-session-length"
        title={t('study.sessionLength')}
        hint={t('settings.sessionHint')}
        choices={SESSION_MINUTES_CHOICES.map((minutes) => ({
          value: sessionValue(minutes),
          label: minutes === null ? t('study.untilDone') : t('study.minutes', { count: minutes }),
        }))}
        selected={sessionValue(sessionMinutes)}
        onSelect={(value) =>
          chooseSessionMinutes(
            SESSION_MINUTES_CHOICES.find((m) => sessionValue(m) === value) ?? null,
          )
        }
      />
      <ChoiceSection<MemoryTarget>
        testID="settings-memory-target"
        title={t('settings.memoryTitle')}
        hint={t('settings.memoryHint')}
        choices={[
          { value: 'standard', label: t('settings.memoryStandard') },
          { value: 'high', label: t('settings.memoryHigh') },
        ]}
        selected={memoryTarget}
        onSelect={chooseMemoryTarget}
      />
      {__DEV__ ? (
        // Development only (never in a release build), so not translated: shows the
        // first-launch screen again without touching any cards.
        <Pressable
          onPress={resetLearningLanguage}
          accessibilityRole="button"
          className="mx-4 rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-inkMuted">DEV: Show welcome screen</Text>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        // Development only: realistic words and study history to try screens on a phone.
        <Pressable
          onPress={loadSamples}
          accessibilityRole="button"
          className="mx-4 rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-inkMuted">DEV: Load sample data</Text>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        // Development only: a clean start before loading sample data again (asks first).
        <Pressable
          onPress={() =>
            Alert.alert(
              'DEV: Delete all data?',
              'Every card, folder, goal and study history of both languages is deleted. Settings stay.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete all', style: 'destructive', onPress: deleteEverything },
              ],
            )
          }
          accessibilityRole="button"
          className="mx-4 rounded-xl border border-dashed border-danger px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-danger">DEV: Delete all data</Text>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        // Development only: memorization forecast timings on this phone.
        <Pressable
          onPress={() => router.push('/dev-forecast')}
          accessibilityRole="button"
          className="mx-4 rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-inkMuted">DEV: Forecast timing</Text>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        // Development only: calls the `ping` Edge Function and shows the answer.
        <Pressable
          onPress={() => void checkServer()}
          accessibilityRole="button"
          className="mx-4 rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-inkMuted">DEV: Check server</Text>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        // Development only: try a study reminder and its tap without waiting for its time.
        <Pressable
          onPress={() => void testReminder()}
          accessibilityRole="button"
          className="mx-4 rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-inkMuted">DEV: Reminder in 10 seconds</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
