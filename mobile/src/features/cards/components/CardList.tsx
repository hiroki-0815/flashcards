import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';

import { usePickFolder } from '@/features/library/usePickFolder';
import { useFolderActions } from '@/features/library/useFolders';
import { openStudy } from '@/features/study/studyLinks';
import { isAppError } from '@/lib/errors';
import { showToast } from '@/lib/toast';
import { useLastGrades } from '@/features/study/useGrading';
import colors from '@/theme/colors';

import { useDeleteCards, useMoveCards } from '../useCardActions';
import { useCardSelection } from '../useCardSelection';
import { useFolderCards } from '../useFolderCards';

import { AddCardButton } from './AddCardButton';
import { CardListItem } from './CardListItem';
import { SelectionBar } from './SelectionBar';

type Props = {
  /** null = the Inbox. */
  folderId: string | null;
  /** Shown above the cards (e.g. a folder's path and subfolders). */
  header?: ReactElement | null;
  /** Cards a Study session would go through (subfolders included); default: these cards. */
  studyCount?: number;
  /** True when the folder has subfolders: then no cards here is not "empty". */
  hasSubfolders?: boolean;
};

/**
 * Cards of the Inbox or one folder, newest first, updating live as cards change. "Select" (or a
 * long press on a card) chooses several cards to move or delete together.
 */
export function CardList({ folderId, header, studyCount, hasSubfolders = false }: Props) {
  const { t } = useTranslation();
  const cards = useFolderCards(folderId);
  const lastGrades = useLastGrades();
  const isInbox = folderId === null;
  const toStudy = studyCount ?? cards.length;
  const selection = useCardSelection(cards.map((card) => card.id));
  const { selecting, selected } = selection;
  const moveCards = useMoveCards();
  const deleteCards = useDeleteCards();
  const pickFolder = usePickFolder();
  const folders = useFolderActions();

  const placeName = (id: string | null) =>
    id === null ? t('library.inboxTitle') : (folders.get(id)?.name ?? '');

  const moveSelected = async () => {
    const ids = [...selected];
    const target = await pickFolder(t('library.moveCardsTitle', { count: ids.length }), folderId);
    if (target === undefined || target === folderId) return;
    try {
      const moved = moveCards(ids, target);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('library.movedCards', { count: moved, place: placeName(target) }));
      selection.finish();
    } catch (e) {
      // e.g. the folder was deleted meanwhile: nothing moved, the choice stays.
      showToast(isAppError(e) ? t(`errors.${e.code}`) : t('common.unexpectedError'));
    }
  };

  const deleteSelected = () => {
    const ids = [...selected];
    Alert.alert(
      t('library.deleteCardsTitle', { count: ids.length }),
      t('library.deleteCardsMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => {
            const deleted = deleteCards(ids);
            showToast(t('library.deletedCards', { count: deleted }));
            selection.finish();
          },
        },
      ],
    );
  };

  return (
    <View className="flex-1 bg-surface">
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
            selected={selecting ? selection.isSelected(item.id) : undefined}
            onPress={() =>
              selecting
                ? selection.toggle(item.id)
                : router.push({ pathname: '/card/[id]', params: { id: item.id } })
            }
            onLongPress={selecting ? undefined : () => selection.start(item.id)}
          />
        )}
        ItemSeparatorComponent={() => <View className="ml-5 h-px bg-line" />}
        ListHeaderComponent={
          <View>
            {header}
            {selecting ? (
              <View className="flex-row items-center justify-between px-5 pb-1 pt-3">
                <Pressable onPress={selection.toggleAll} accessibilityRole="button" hitSlop={8}>
                  <Text className="text-base text-ink">
                    {selection.allSelected ? t('library.deselectAll') : t('library.selectAll')}
                  </Text>
                </Pressable>
                <Text className="text-sm text-inkMuted">
                  {t('library.selectedCount', { count: selected.length })}
                </Text>
                <Pressable onPress={selection.finish} accessibilityRole="button" hitSlop={8}>
                  <Text className="text-base font-semibold text-ink">{t('common.done')}</Text>
                </Pressable>
              </View>
            ) : toStudy > 0 ? (
              <View className="flex-row items-center gap-3 px-5 pb-1 pt-3">
                <Text className="flex-1 text-sm text-inkMuted">
                  {t('library.cardCount', { count: toStudy })}
                </Text>
                {cards.length > 0 ? (
                  <Pressable
                    onPress={() => selection.start()}
                    accessibilityRole="button"
                    hitSlop={8}
                  >
                    <Text className="text-base text-ink">{t('library.select')}</Text>
                  </Pressable>
                ) : null}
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
            ) : null}
          </View>
        }
        ListEmptyComponent={
          hasSubfolders ? undefined : (
            <View className="items-center gap-2 px-8 pt-16">
              <Text className="text-center text-lg font-semibold text-ink">
                {isInbox ? t('library.emptyTitle') : t('library.folderEmptyTitle')}
              </Text>
              <Text className="text-center text-base text-inkMuted">
                {isInbox ? t('library.emptyHint') : t('library.folderEmptyHint')}
              </Text>
              <AddCardButton folderId={folderId} />
            </View>
          )
        }
      />
      {selecting ? (
        <SelectionBar
          count={selected.length}
          onMove={() => void moveSelected()}
          onDelete={deleteSelected}
        />
      ) : null}
    </View>
  );
}
