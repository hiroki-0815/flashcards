import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, type AccessibilityActionEvent } from 'react-native';

import colors from '@/theme/colors';

type Props = {
  icon: ComponentProps<typeof Ionicons>['name'];
  name: string;
  /** Cards inside, subfolders included. */
  count: number;
  onPress: () => void;
  onLongPress?: () => void;
  /** Shown at the right instead of the ›, e.g. a ≡ drag handle. */
  handle?: ReactNode;
  /** Extra VoiceOver actions (e.g. Move up / Move down). */
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
};

/** A row that opens the Inbox or a folder, with its card count. */
export function FolderRow({
  icon,
  name,
  count,
  onPress,
  onLongPress,
  handle,
  accessibilityActions,
  onAccessibilityAction,
}: Props) {
  return (
    <Pressable
      testID="library-row"
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      accessibilityRole="button"
      className="flex-row items-center gap-3 px-5 py-3.5 active:bg-field"
    >
      <Ionicons name={icon} size={22} color={colors.inkMuted} />
      <Text testID="library-row-name" className="flex-1 text-lg text-ink" numberOfLines={1}>
        {name}
      </Text>
      <Text testID="library-row-count" className="text-base text-inkMuted">
        {count}
      </Text>
      {handle ?? <Ionicons name="chevron-forward" size={18} color={colors.subtle} />}
    </Pressable>
  );
}
