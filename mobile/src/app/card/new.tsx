import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { CardContentInput } from '@/features/cards/cardService';
import { CardFormScreen } from '@/features/cards/components/CardFormScreen';
import { useCreateCard } from '@/features/cards/useCardActions';
import { requestFolderPick } from '@/features/library/folderPick';
import { useFolder } from '@/features/library/useFolders';
import { showToast } from '@/lib/toast';

/** New card. Starts in `?folderId=` if given, else the Inbox; the user can pick another place. */
export default function NewCardScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ folderId?: string }>();
  const [folderId, setFolderId] = useState<string | null>(params.folderId ?? null);
  const folder = useFolder(folderId ?? '');
  const placeName = folder ? folder.name : t('library.inboxTitle');
  const createCard = useCreateCard();

  const save = useCallback(
    (input: CardContentInput) => {
      const card = createCard({ ...input, folderId });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('cardForm.savedTo', { term: card.term, place: placeName }));
    },
    [createCard, folderId, placeName, t],
  );

  // Opens the picker and applies the answer when it comes back (the tap itself returns at once).
  const chooseFolder = async () => {
    const choice = requestFolderPick();
    router.push({
      pathname: '/folder/pick',
      params: { selected: folder ? folder.id : '', title: t('cardForm.saveToTitle') },
    });
    const result = await choice;
    if (result !== undefined) setFolderId(result);
  };

  // Back to where the form was opened from (a folder screen), or the app's start.
  const fallback: Href = params.folderId
    ? { pathname: '/folder/[id]', params: { id: params.folderId } }
    : '/';

  return (
    <CardFormScreen
      title={t('cardForm.newTitle')}
      onSave={save}
      fallback={fallback}
      destination={{ name: placeName, isInbox: !folder, onPress: () => void chooseFolder() }}
    />
  );
}
