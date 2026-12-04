import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';
import { useReorderableDrag } from 'react-native-reorderable-list';

import colors from '@/theme/colors';

/**
 * ≡ inside a ReorderableList row: long-press it to pick the row up, then drag. Must be rendered
 * by a row of a ReorderableList.
 */
export function DragHandle() {
  const { t } = useTranslation();
  const drag = useReorderableDrag();
  return (
    <Pressable
      testID="drag-handle"
      onLongPress={drag}
      delayLongPress={250}
      hitSlop={12}
      accessibilityLabel={t('folders.dragHandle')}
    >
      <Ionicons name="reorder-three" size={26} color={colors.subtle} />
    </Pressable>
  );
}

/** VoiceOver can't drag: rows offer "Move up" / "Move down" actions instead. */
export function useReorderActions(index: number, count: number, move: (toIndex: number) => void) {
  const { t } = useTranslation();
  return {
    accessibilityActions: [
      ...(index > 0 ? [{ name: 'moveUp', label: t('folders.moveUp') }] : []),
      ...(index < count - 1 ? [{ name: 'moveDown', label: t('folders.moveDown') }] : []),
    ],
    onAccessibilityAction: ({ nativeEvent }: { nativeEvent: { actionName: string } }) =>
      move(nativeEvent.actionName === 'moveUp' ? index - 1 : index + 1),
  };
}
