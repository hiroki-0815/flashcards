import * as Haptics from 'expo-haptics';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { showToast } from '@/components/ui/toast';
import type { CardContentInput } from '@/features/flashcards/cardService';
import { CardFormScreen } from '@/features/flashcards/components/CardFormScreen';
import { useCreateCard } from '@/features/flashcards/useCreateCard';

export default function NewCardScreen() {
  const { t } = useTranslation();
  const createCard = useCreateCard();
  const save = useCallback(
    (input: CardContentInput) => {
      const card = createCard(input); // no folder: new cards go to the Inbox
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('cardForm.saved', { term: card.term }));
    },
    [createCard, t],
  );
  return <CardFormScreen title={t('cardForm.newTitle')} onSave={save} fallback="/" />;
}
