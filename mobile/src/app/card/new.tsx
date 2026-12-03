import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, type Href } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { showToast } from '@/lib/toast';
import type { CardContentInput } from '@/features/cards/cardService';
import { CardFormScreen } from '@/features/cards/components/CardFormScreen';
import { useCreateCard } from '@/features/cards/useCardActions';
import { useFolder } from '@/features/library/useFolders';

/** New card. `?folderId=` saves it into that folder; without it, into the Inbox. */
export default function NewCardScreen() {
  const { t } = useTranslation();
  const { folderId } = useLocalSearchParams<{ folderId?: string }>();
  const folder = useFolder(folderId ?? '');
  const createCard = useCreateCard();

  const save = useCallback(
    (input: CardContentInput) => {
      const card = createCard({ ...input, folderId: folderId ?? null });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('cardForm.saved', { term: card.term }));
    },
    [createCard, folderId, t],
  );

  const fallback: Href = folderId ? { pathname: '/folder/[id]', params: { id: folderId } } : '/';
  return (
    <CardFormScreen
      title={t('cardForm.newTitle')}
      onSave={save}
      fallback={fallback}
      destination={
        folder ? { name: folder.name, isInbox: false } : { name: t('library.inboxTitle'), isInbox: true }
      }
    />
  );
}
