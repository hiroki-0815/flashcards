import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { showToast } from '@/components/ui/toast';
import { toFormValues } from '@/features/flashcards/cardFormValues';
import type { CardContentInput } from '@/features/flashcards/cardService';
import { CardFormScreen } from '@/features/flashcards/components/CardFormScreen';
import { useCardSnapshot, useUpdateCard } from '@/features/flashcards/useCardActions';
import { goBackOr } from '@/lib/navigation';

export default function EditCardScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const readCard = useCardSnapshot(id);
  const [card] = useState(readCard);
  const updateCard = useUpdateCard(id);

  // Deleted meanwhile (or a bad link): nothing to edit.
  useEffect(() => {
    if (!card) {
      showToast(t('errors.card/not-found'));
      goBackOr('/library');
    }
  }, [card, t]);

  const save = useCallback(
    (input: CardContentInput) => {
      updateCard(input);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('cardForm.changesSaved'));
    },
    [updateCard, t],
  );

  if (!card) return null;
  return (
    <CardFormScreen
      title={t('cardForm.editTitle')}
      initial={toFormValues(card)}
      onSave={save}
      fallback={{ pathname: '/card/[id]', params: { id } }}
    />
  );
}
