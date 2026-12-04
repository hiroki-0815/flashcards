import { router } from 'expo-router';
import type { ComponentProps, ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Alert, Pressable, Text, View } from 'react-native';
import ReorderableList, { type ReorderableListReorderEvent } from 'react-native-reorderable-list';

import { DragHandle, useReorderActions } from '@/components/ui/DragHandle';
import { usePickFolder } from '@/features/library/usePickFolder';
import { useFolderActions } from '@/features/library/useFolders';
import { openStudy } from '@/features/study/studyLinks';
import { isAppError } from '@/lib/errors';
import { showToast } from '@/lib/toast';
import { useLastGrades } from '@/features/study/useGrading';
import colors from '@/theme/colors';
import { useHeaderHeight } from '@/lib/headerHeight';

import { useDeleteCards, useMoveCardTo, useMoveCards } from '../useCardActions';
import { useCardSelection } from '../useCardSelection';
import type { Card } from '../cardRepository';
import { useFolderCards } from '../useFolderCards';

import { AddCardButton } from './AddCardButton';
import { CardListItem } from './CardListItem';
import { SelectionBar } from './SelectionBar';

type CardRowProps = ComponentProps<typeof CardListItem> & {
  card: Card;
  index: number;
  count: number;
  canReorder: boolean;
  onMove: (id: string, toIndex: number) => void;
};

/** A card in a folder or the Inbox: with 2+ cards, a ≡ handle drags it (VoiceOver: Move up/down). */
function CardRow({ card, index, count, canReorder, onMove, ...item }: CardRowProps) {
  const reorderActions = useReorderActions(index, count, (to) => onMove(card.id, to));
  return (
    <CardListItem
      card={card}
      {...item}
      handle={canReorder ? <DragHandle /> : undefined}
      {...(canReorder ? reorderActions : {})}
    />
  );
}

type Props = {
  /** null = the Inbox. */
  folderId: string | null;
  /** Shown above the cards (e.g. a folder's path and subfolders). */
  header?: ReactElement | null;
  /** Cards a Study session would go through (subfolders included); default: these cards. */
  studyCount?: number;
  /**
   * Rows shown above the cards that can be dragged among themselves (a folder's subfolders),
   * each rendered by the caller (it can use a drag handle). No cards here is then not "empty".
   */
  leading?: { key: string; render: (index: number) => ReactElement }[];
  /** Shown right after the leading rows (e.g. "New folder"). */
  afterLeading?: ReactElement | null;
  /** A leading row was dropped at a new position (both indexes among the leading rows). */
  onMoveLeading?: (from: number, to: number) => void;
};

type Item =
  | { kind: 'leading'; key: string; index: number }
  | { kind: 'section'; key: string }
  | { kind: 'card'; key: string; card: Card; index: number };

/**
 * Cards of the Inbox or one folder, newest first, updating live as cards change. "Select" (or a
 * long press on a card) chooses several cards to move or delete together.
 */
export function CardList({
  folderId,
  header,
  studyCount,
  leading = [],
  afterLeading,
  onMoveLeading,
}: Props) {
  const { t } = useTranslation();
  const headerHeight = useHeaderHeight();
  const cards = useFolderCards(folderId);
  const lastGrades = useLastGrades();
  const isInbox = folderId === null;
  const toStudy = studyCount ?? cards.length;
  const selection = useCardSelection(cards.map((card) => card.id));
  const { selecting, selected } = selection;
  const moveCards = useMoveCards();
  const moveCardTo = useMoveCardTo();
  const deleteCards = useDeleteCards();
  const pickFolder = usePickFolder();
  const folders = useFolderActions();

  // One list: the leading rows, then a section (count, Select, Study), then the cards. Only
  // leading rows can be dragged (cards have no handle yet).
  const items: Item[] = [
    ...leading.map((row, index) => ({
      kind: 'leading' as const,
      key: `leading:${row.key}`,
      index,
    })),
    { kind: 'section', key: 'section' },
    ...cards.map((card, index) => ({ kind: 'card' as const, key: card.id, card, index })),
  ];

  // Folders stay above the section, cards below it: a row dropped on the other side of the
  // section lands at the nearest end of its own group.
  const firstCard = leading.length + 1;
  const handleReorder = ({ from, to }: ReorderableListReorderEvent) => {
    if (from < leading.length) {
      const target = Math.min(to, leading.length - 1);
      if (target !== from) onMoveLeading?.(from, target);
    } else if (from >= firstCard) {
      // Dropped up among the folders: a negative place, which the service clamps to the first card.
      const card = cards[from - firstCard];
      const target = to - firstCard;
      if (card && target !== from - firstCard) moveCardTo(card.id, target);
    }
  };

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

  const sectionHeader = selecting ? (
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
        <Pressable onPress={() => selection.start()} accessibilityRole="button" hitSlop={8}>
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
  ) : null;

  const empty =
    cards.length === 0 && leading.length === 0 ? (
      <View className="items-center gap-2 px-8 pt-16">
        <Text className="text-center text-lg font-semibold text-ink">
          {isInbox ? t('library.emptyTitle') : t('library.folderEmptyTitle')}
        </Text>
        <Text className="text-center text-base text-inkMuted">
          {isInbox ? t('library.emptyHint') : t('library.folderEmptyHint')}
        </Text>
        <AddCardButton folderId={folderId} />
      </View>
    ) : null;

  const renderItem = ({ item }: { item: Item }) => {
    if (item.kind === 'leading') {
      // Lines are drawn inside each row, never as list separators: separators depend on the
      // neighbouring row, so they change while a row is dragged and make rows jump.
      return (
        <View className="border-b border-line bg-surface">
          {leading[item.index].render(item.index)}
        </View>
      );
    }
    if (item.kind === 'section') {
      return (
        <View className="bg-surface">
          {afterLeading}
          {sectionHeader}
          {empty}
        </View>
      );
    }
    const { card } = item;
    return (
      <View className="bg-surface">
        {card.id === cards[0]?.id ? null : <View className="ml-5 h-px bg-line" />}
        <CardRow
          card={card}
          index={item.index}
          count={cards.length}
          // No dragging while choosing cards: the rows are checkboxes then.
          canReorder={!selecting && cards.length > 1}
          onMove={moveCardTo}
          lastGrade={lastGrades.get(card.id)}
          selected={selecting ? selection.isSelected(card.id) : undefined}
          onPress={() =>
            selecting
              ? selection.toggle(card.id)
              : router.push({ pathname: '/card/[id]', params: { id: card.id } })
          }
          onLongPress={selecting ? undefined : () => selection.start(card.id)}
        />
      </View>
    );
  };

  return (
    <View className="flex-1 bg-surface">
      {/* A third-party list (no className support): the View above gives the background. */}
      <ReorderableList<Item>
        // The iOS header is translucent. Drag lists must not use contentInsetAdjustmentBehavior:
        // picking a row up scrolls the list to offset 0, ignoring the inset, and everything
        // jumps up under the header. Leave room with padding instead (a runtime value, so an
        // inline style: Tailwind can't express it).
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingTop: headerHeight }}
        data={items}
        keyExtractor={(item) => item.key}
        onReorder={handleReorder}
        // The list starts behind the translucent header: without this, the top auto-scroll zone
        // lies under the first rows, and picking one up scrolls the list away from the finger.
        autoscrollThresholdOffset={{ top: headerHeight }}
        renderItem={renderItem}
        ListHeaderComponent={header ?? undefined}
        // Room above the home indicator (the inset used to add it).
        ListFooterComponent={<View className="h-10" />}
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
