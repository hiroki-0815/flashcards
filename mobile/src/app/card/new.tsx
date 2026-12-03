import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';

import { showToast } from '@/components/ui/toast';
import { CardFormFields } from '@/features/flashcards/components/CardFormFields';
import type { CardContentInput } from '@/features/flashcards/cardService';
import { useCardForm } from '@/features/flashcards/useCardForm';
import { useCreateCard } from '@/features/flashcards/useCreateCard';

export default function NewCardScreen() {
  const { t } = useTranslation();
  const createCard = useCreateCard();
  const form = useCardForm(
    useCallback(
      (input: CardContentInput) => {
        const card = createCard(input); // no folder: new cards go to the Inbox
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        showToast(t('cardForm.saved', { term: card.term }));
        router.back();
      },
      [createCard, t],
    ),
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t('cardForm.newTitle'),
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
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
              <Text className={`text-base font-semibold ${form.canSubmit ? 'text-ink' : 'text-subtle'}`}>
                {t('cardForm.save')}
              </Text>
            </Pressable>
          ),
        }}
      />
      <CardFormFields form={form} />
    </>
  );
}
