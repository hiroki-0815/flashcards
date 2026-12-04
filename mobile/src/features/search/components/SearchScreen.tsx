import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Text, TextInput, View } from 'react-native';

import { CardListItem } from '@/features/cards/components/CardListItem';
import colors from '@/theme/colors';

import { useSearch } from '../useSearch';

/** The Search tab: find any word in the library by its word, reading or meaning. */
export function SearchScreen() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const results = useSearch(query);
  const searching = query.trim() !== '';

  return (
    <FlatList
      className="flex-1 bg-surface"
      // The iOS header is translucent; let it push the list below it.
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      data={results}
      keyExtractor={(result) => result.card.id}
      renderItem={({ item }) => (
        <CardListItem
          card={item.card}
          place={item.folderName ?? t('library.inboxTitle')}
          onPress={() => router.push({ pathname: '/card/[id]', params: { id: item.card.id } })}
        />
      )}
      ItemSeparatorComponent={() => <View className="ml-5 h-px bg-line" />}
      ListHeaderComponent={
        <View className="gap-2 px-4 pb-2 pt-3">
          <View className="flex-row items-center gap-2 rounded-xl bg-field px-3">
            <Ionicons name="search" size={18} color={colors.inkMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('search.placeholder')}
              placeholderTextColor={colors.subtle}
              accessibilityLabel={t('search.label')}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
              className="flex-1 py-3 text-base text-ink"
            />
          </View>
          {searching && results.length > 0 ? (
            <Text className="px-1 text-sm text-inkMuted">
              {t('search.resultCount', { count: results.length })}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <View className="items-center gap-2 px-8 pt-12">
          <Text className="text-center text-base text-inkMuted">
            {searching ? t('search.noResults', { query: query.trim() }) : t('search.hint')}
          </Text>
        </View>
      }
    />
  );
}
