import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';

import colors from '@/theme/colors';

/** Opens the new-card form for a folder (null = Inbox). */
export const openNewCard = (folderId: string | null) =>
  router.push(folderId ? { pathname: '/card/new', params: { folderId } } : '/card/new');

/** "＋" for a screen header. */
export function AddCardHeaderButton({ folderId }: { folderId: string | null }) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={() => openNewCard(folderId)}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={t('library.addCard')}
    >
      <Ionicons name="add" size={28} color={colors.ink} />
    </Pressable>
  );
}

/** Large "Add card" button for empty lists. */
export function AddCardButton({ folderId }: { folderId: string | null }) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={() => openNewCard(folderId)}
      accessibilityRole="button"
      accessibilityLabel={t('library.addCard')}
      className="mt-4 flex-row items-center gap-2 rounded-full bg-ink px-6 py-3 active:opacity-70"
    >
      <Ionicons name="add" size={20} color={colors.surface} />
      <Text className="text-base font-semibold text-surface">{t('library.addCard')}</Text>
    </Pressable>
  );
}
