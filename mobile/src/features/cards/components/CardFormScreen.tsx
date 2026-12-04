import { Stack, type Href } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, Text } from 'react-native';

import type { LearningLanguage } from '@/lib/languages';
import { goBackOr } from '@/lib/navigation';

import type { CardFormValues } from '../cardFormValues';
import type { CardContentInput } from '../cardService';
import { useCardForm } from '../useCardForm';

import { CardFormFields, type Destination } from './CardFormFields';

type Props = {
  title: string;
  /** Values to start from; omit for an empty new card. */
  initial?: CardFormValues;
  /** Saves the card (may throw AppError). The screen closes afterwards. */
  onSave: (input: CardContentInput) => void;
  /** Where to go when closing if there is no previous screen. */
  fallback: Href;
  /** The card's language (new card: the one being learned). */
  language: LearningLanguage;
  destination?: Destination;
  /** The card being edited (left out of the duplicate warning). */
  cardId?: string;
};

/**
 * Modal screen shared by "New card" and "Edit card": Close and Save in the header, and
 * a "Discard changes?" prompt so typed input is never lost by accident.
 */
export function CardFormScreen({
  title,
  initial,
  onSave,
  fallback,
  language,
  destination,
  cardId,
}: Props) {
  const { t } = useTranslation();
  const form = useCardForm(
    useCallback(
      (input: CardContentInput) => {
        onSave(input);
        goBackOr(fallback);
      },
      [onSave, fallback],
    ),
    initial,
  );

  const close = () => {
    if (!form.isDirty) {
      goBackOr(fallback);
      return;
    }
    Alert.alert(t('cardForm.discardTitle'), t('cardForm.discardMessage'), [
      { text: t('cardForm.keepEditing'), style: 'cancel' },
      { text: t('cardForm.discard'), style: 'destructive', onPress: () => goBackOr(fallback) },
    ]);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title,
          // Swiping the sheet down would drop unsaved input without asking: block it then.
          gestureEnabled: !form.isDirty,
          headerLeft: () => (
            <Pressable onPress={close} hitSlop={12} accessibilityRole="button">
              <Text className="text-base text-ink">{t('common.close')}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              onPress={form.submit}
              disabled={!form.canSubmit}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityState={{ disabled: !form.canSubmit }}
            >
              <Text
                className={`text-base font-semibold ${form.canSubmit ? 'text-ink' : 'text-subtle'}`}
              >
                {t('cardForm.save')}
              </Text>
            </Pressable>
          ),
        }}
      />
      <CardFormFields form={form} language={language} destination={destination} cardId={cardId} />
    </>
  );
}
