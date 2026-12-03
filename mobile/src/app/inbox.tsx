import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AddCardHeaderButton } from '@/features/cards/components/AddCardButton';
import { CardList } from '@/features/cards/components/CardList';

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
