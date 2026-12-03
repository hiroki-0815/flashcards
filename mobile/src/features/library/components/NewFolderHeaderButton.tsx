import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';

import colors from '@/theme/colors';

/** "＋ New folder" in the Library header: always visible, however long the list gets. */
export function NewFolderHeaderButton() {
  const { t } = useTranslation();
  return (
    <Pressable
      testID="new-folder-header"
      onPress={() => router.push('/folder/new')}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t('library.newFolder')}
      className="mr-4 flex-row items-center gap-1 active:opacity-60"
    >
      <Ionicons name="add" size={22} color={colors.ink} />
      <Text className="text-base font-semibold text-ink">{t('library.newFolder')}</Text>
    </Pressable>
  );
}
