import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';

import { FolderPicker } from '@/features/library/components/FolderPicker';
import { answerFolderPick } from '@/features/library/folderPick';
import { goBackOr } from '@/lib/navigation';

/**
 * "Which folder?" screen. Opened together with requestFolderPick(); answers with the choice,
 * or with "cancelled" when it closes any other way (Cancel, swipe down).
 * Params: `selected` (current folder id, empty = Inbox), `title`.
 */
export default function FolderPickScreen() {
  const { t } = useTranslation();
  const { selected, title } = useLocalSearchParams<{ selected?: string; title?: string }>();

  useEffect(() => () => answerFolderPick(undefined), []);

  const choose = (folderId: string | null) => {
    answerFolderPick(folderId);
    goBackOr('/');
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: title ?? '',
          headerLeft: () => (
            <Pressable onPress={() => goBackOr('/')} hitSlop={12} accessibilityRole="button">
              <Text className="text-base text-ink">{t('common.cancel')}</Text>
            </Pressable>
          ),
        }}
      />
      <FolderPicker selectedId={selected ? selected : null} onSelect={choose} />
    </>
  );
}
