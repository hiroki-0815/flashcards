import { Stack, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text } from 'react-native';

import { useLearningLanguage } from '@/features/settings/useLearningLanguage';
import { TextField } from '@/components/ui/TextField';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import { goBackOr } from '@/lib/navigation';

type Props = {
  title: string;
  submitLabel: string;
  initialName?: string;
  /** Creates or renames (may throw AppError); the screen closes afterwards. */
  onSubmit: (name: string) => void;
  fallback: Href;
};

/** Small modal with one name field, shared by "New folder" and "Rename folder". */
export function FolderNameScreen({
  title,
  submitLabel,
  initialName = '',
  onSubmit,
  fallback,
}: Props) {
  const language = useLearningLanguage();
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<AppErrorCode | 'unexpected' | null>(null);
  const submitted = useRef(false); // double-tap guard
  const canSubmit = name.trim() !== '';

  const submit = () => {
    if (!canSubmit || submitted.current) return;
    submitted.current = true;
    try {
      onSubmit(name);
      goBackOr(fallback);
    } catch (e) {
      submitted.current = false;
      if (isAppError(e)) setError(e.code);
      else {
        console.error('Saving the folder failed', e);
        setError('unexpected');
      }
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerLeft: () => (
            <Pressable onPress={() => goBackOr(fallback)} hitSlop={12} accessibilityRole="button">
              <Text className="text-base text-ink">{t('common.cancel')}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              onPress={submit}
              disabled={!canSubmit}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit }}
            >
              <Text className={`text-base font-semibold ${canSubmit ? 'text-ink' : 'text-subtle'}`}>
                {submitLabel}
              </Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        className="flex-1 bg-surface"
        contentContainerClassName="gap-3 p-5"
        // The iOS header is translucent; let it push the content below it.
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        <TextField
          label={t('folders.nameLabel')}
          placeholder={t(`folders.namePlaceholder.${language}`)}
          value={name}
          onChangeText={(value) => {
            setName(value);
            setError(null);
          }}
          autoFocus
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        {error ? (
          <Text accessibilityRole="alert" className="text-base text-danger">
            {error === 'unexpected' ? t('common.unexpectedError') : t(`errors.${error}`)}
          </Text>
        ) : null}
      </ScrollView>
    </>
  );
}
