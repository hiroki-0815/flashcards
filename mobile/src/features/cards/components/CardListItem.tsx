import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Pressable, Text, View, type AccessibilityActionEvent } from 'react-native';

import { GradeBadge } from '@/features/study/components/GradeBadge';
import type { ReviewGrade } from '@/features/study/scheduler';
import colors from '@/theme/colors';

import type { Card } from '../cardRepository';

type Props = {
  card: Pick<Card, 'term' | 'reading' | 'meaning'>;
  /** Where the card is (folder name), shown on the right; e.g. in search results. */
  place?: string;
  /** The learner's last answer for the card, if it was ever studied. */
  lastGrade?: ReviewGrade;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Set while choosing several cards: shows a check circle (true = chosen). */
  selected?: boolean;
  /** Shown at the right end, e.g. a ≡ drag handle. */
  handle?: ReactNode;
  /** Extra VoiceOver actions (e.g. Move up / Move down). */
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
};

/** One card in a list: the word, its reading, and the meaning on one line. */
export function CardListItem({
  card,
  place,
  lastGrade,
  onPress,
  onLongPress,
  selected,
  handle,
  accessibilityActions,
  onAccessibilityAction,
}: Props) {
  const selecting = selected !== undefined;
  return (
    <Pressable
      testID="card-row"
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={selecting ? 'checkbox' : 'button'}
      accessibilityState={selecting ? { checked: selected } : undefined}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      className="flex-row items-center gap-3 px-5 py-3 active:bg-field"
    >
      {selecting ? (
        <Ionicons
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={24}
          color={selected ? colors.ink : colors.subtle}
        />
      ) : null}
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text
            testID="card-term"
            className="shrink text-lg font-semibold text-ink"
            numberOfLines={1}
          >
            {card.term}
          </Text>
          {card.reading ? (
            <Text className="shrink text-sm text-inkMuted" numberOfLines={1}>
              {card.reading}
            </Text>
          ) : null}
          {lastGrade ? (
            <View className="ml-auto">
              <GradeBadge grade={lastGrade} />
            </View>
          ) : null}
          {place ? (
            <Text
              testID="card-place"
              className={`${lastGrade ? '' : 'ml-auto '}shrink-0 text-sm text-subtle`}
              numberOfLines={1}
            >
              {place}
            </Text>
          ) : null}
        </View>
        {card.meaning ? (
          <Text className="text-base text-inkMuted" numberOfLines={1}>
            {card.meaning}
          </Text>
        ) : null}
      </View>
      {handle}
    </Pressable>
  );
}
