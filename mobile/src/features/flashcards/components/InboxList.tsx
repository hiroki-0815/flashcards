import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, Text, View } from 'react-native';

import { useFolderCards } from '../useFolderCards';

import { CardListItem } from './CardListItem';

/** The Inbox: unsorted cards, newest first, updating live as cards are added or deleted. */
export function InboxList() {
  const { t } = useTranslation();
  const cards = useFolderCards(null);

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
          onPress={() => router.push({ pathname: '/card/[id]', params: { id: item.id } })}
        />
      )}
      ItemSeparatorComponent={() => <View className="ml-5 h-px bg-line" />}
      ListHeaderComponent={
        <View className="flex-row items-baseline justify-between px-5 pb-2 pt-4">
          <Text className="text-xl font-bold text-ink">{t('library.inboxTitle')}</Text>
          <Text className="text-sm text-inkMuted">{t('library.cardCount', { count: cards.length })}</Text>
        </View>
      }
      ListEmptyComponent={
        <View className="items-center gap-2 px-8 pt-16">
          <Text className="text-center text-lg font-semibold text-ink">{t('library.emptyTitle')}</Text>
          <Text className="text-center text-base text-inkMuted">{t('library.emptyHint')}</Text>
        </View>
      }
    />
  );
}
