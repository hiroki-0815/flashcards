import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { AddCardHeaderButton } from '@/features/flashcards/components/AddCardButton';
import { CardList } from '@/features/flashcards/components/CardList';
import { goBackOr } from '@/lib/navigation';
import colors from '@/theme/colors';

import { useFolderMenu } from '../useFolderMenu';
import { useFolder } from '../useFolders';

type Props = { id: string };

/** A folder's cards, with its name as the title and a "…" menu for Rename / Delete. */
export function FolderScreen({ id }: Props) {
  const { t } = useTranslation();
  const folder = useFolder(id);
  const openMenu = useFolderMenu(useCallback(() => goBackOr('/library'), []));

  if (!folder) return <PlaceholderScreen message={t('errors.folder/not-found')} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: folder.name,
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              <AddCardHeaderButton folderId={id} />
              <Pressable
                onPress={() => openMenu(folder)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t('folders.moreActions')}
              >
                <Ionicons name="ellipsis-horizontal-circle-outline" size={26} color={colors.ink} />
              </Pressable>
            </View>
          ),
        }}
      />
      <CardList folderId={id} />
    </>
  );
}
