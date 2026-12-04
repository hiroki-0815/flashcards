import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Text, TextInput, View } from 'react-native';

import { CardListItem } from '@/features/cards/components/CardListItem';
import { useLibraryOverview } from '@/features/library/useFolders';
import { useLastGrades } from '@/features/study/useGrading';
import colors from '@/theme/colors';

import {
  effectiveSort,
  isBrowsing,
  SORTS,
  STATUS_FILTERS,
  type FolderFilter,
  type Sort,
  type StatusFilter,
} from '../browse';
import { useSearch } from '../useSearch';
import { FilterChips } from './FilterChips';

/**
 * The Search tab: find any word by its word, reading or meaning, and browse the library by
 * status and folder, in the chosen order.
 */
export function SearchScreen() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [folder, setFolder] = useState<FolderFilter>('all');
  const [sort, setSort] = useState<Sort | null>(null);
  const options = { query, status, folder, sort };
  const results = useSearch(options);
  const lastGrades = useLastGrades();
  const searching = query.trim() !== '';
  const browsing = isBrowsing(options);
  const { folders } = useLibraryOverview();
  // "Best match" is only offered while there is something to match.
  const sorts = SORTS.filter((s) => s !== 'relevance' || searching);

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
          lastGrade={lastGrades.get(item.card.id)}
          onPress={() => router.push({ pathname: '/card/[id]', params: { id: item.card.id } })}
        />
      )}
      ItemSeparatorComponent={() => <View className="ml-5 h-px bg-line" />}
      ListHeaderComponent={
        <View className="gap-2 pb-2 pt-3">
          <View className="mx-4 flex-row items-center gap-2 rounded-xl bg-field px-3">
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
          <FilterChips
            label={t('search.statusLabel')}
            chips={STATUS_FILTERS.map((value) => ({ value, label: t(`search.status.${value}`) }))}
            selected={status}
            onSelect={setStatus}
          />
          <FilterChips<FolderFilter>
            label={t('search.folderLabel')}
            chips={[
              { value: 'all', label: t('search.allFolders') },
              { value: null, label: t('library.inboxTitle') },
              ...folders.map((f) => ({ value: f.id, label: f.name })),
            ]}
            selected={folder}
            onSelect={setFolder}
          />
          <FilterChips
            label={t('search.sortLabel')}
            chips={sorts.map((value) => ({ value, label: t(`search.sort.${value}`) }))}
            selected={effectiveSort(options)}
            onSelect={setSort}
          />
          {browsing && results.length > 0 ? (
            <Text className="px-5 text-sm text-inkMuted">
              {t('search.resultCount', { count: results.length })}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <View className="items-center gap-2 px-8 pt-12">
          <Text className="text-center text-base text-inkMuted">
            {searching
              ? t('search.noResults', { query: query.trim() })
              : browsing
                ? t('search.noCardsFit')
                : t('search.hint')}
          </Text>
        </View>
      }
    />
  );
}
