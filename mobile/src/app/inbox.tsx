import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AddCardHeaderButton } from '@/features/flashcards/components/AddCardButton';
import { CardList } from '@/features/flashcards/components/CardList';

export default function InboxScreen() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen
        options={{
          title: t('library.inboxTitle'),
          headerRight: () => <AddCardHeaderButton folderId={null} />,
        }}
      />
      <CardList folderId={null} />
    </>
  );
}
