import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FlatList, Pressable, Text, View } from 'react-native';

import { openStudy } from '@/features/study/studyLinks';
import { useLastGrades } from '@/features/study/useGrading';
import colors from '@/theme/colors';

import { useFolderCards } from '../useFolderCards';

import { AddCardButton } from './AddCardButton';
import { CardListItem } from './CardListItem';

type Props = {
  /** null = the Inbox. */
  folderId: string | null;
};

/** Cards of the Inbox or one folder, newest first, updating live as cards change. */
export function CardList({ folderId }: Props) {
  const { t } = useTranslation();
  const cards = useFolderCards(folderId);
  const lastGrades = useLastGrades();
  const isInbox = folderId === null;

  return (
    <FlatList
      className="flex-1 bg-surface"
      // The iOS header is translucent; let it push the list below it.
      contentInsetAdjustmentBehavior="automatic"
      data={cards}
      keyExtractor={(card) => card.id}
      renderItem={({ item }) => (
        <CardListItem
          card={item}
          lastGrade={lastGrades.get(item.id)}
          onPress={() => router.push({ pathname: '/card/[id]', params: { id: item.id } })}
        />
      )}
      ItemSeparatorComponent={() => <View className="ml-5 h-px bg-line" />}
      ListHeaderComponent={
        cards.length > 0 ? (
          <View className="flex-row items-center justify-between px-5 pb-1 pt-3">
            <Text className="text-sm text-inkMuted">
              {t('library.cardCount', { count: cards.length })}
            </Text>
            <Pressable
              onPress={() => openStudy(folderId)}
              accessibilityRole="button"
              accessibilityLabel={t('library.study')}
              className="flex-row items-center gap-1 rounded-full bg-ink px-4 py-2 active:opacity-80"
            >
              <Ionicons name="play" size={14} color={colors.surface} />
              <Text className="text-base font-semibold text-surface">{t('library.study')}</Text>
            </Pressable>
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        <View className="items-center gap-2 px-8 pt-16">
          <Text className="text-center text-lg font-semibold text-ink">
            {isInbox ? t('library.emptyTitle') : t('library.folderEmptyTitle')}
          </Text>
          <Text className="text-center text-base text-inkMuted">
            {isInbox ? t('library.emptyHint') : t('library.folderEmptyHint')}
          </Text>
          <AddCardButton folderId={folderId} />
        </View>
      }
    />
  );
}
