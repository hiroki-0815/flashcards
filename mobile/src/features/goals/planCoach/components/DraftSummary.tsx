// Study Coach (M4.5): the draft as it stands, always in view above the conversation's input. The
// words, the plan's daily time (marked when it is the recommendation), the learner's limit, the
// deadline and the recommendation when the plan differs from it: only decided values, in plain
// words, no word about who decided. The three times look different: the plan's time filled, the
// limit outlined, the recommendation as plain text. The daily time and the deadline open the
// same choices as the conversation's buttons. With the keyboard up: one scrolling row, no title.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { useKeyboardVisible } from '@/lib/useKeyboardVisible';
import colors from '@/theme/colors';

import { useFormatDay } from '../../components/useFormatDay';
import type { DraftSummary as Summary } from '../planConversation';

type Icon = ComponentProps<typeof Ionicons>['name'];

export function DraftSummary({
  summary,
  busy,
  onChangeTime,
  onChangeDeadline,
}: {
  summary: Summary;
  /** A message is being read: nothing to tap until it is answered. */
  busy: boolean;
  onChangeTime: () => void;
  onChangeDeadline: () => void;
}) {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const compact = useKeyboardVisible();
  const { words, minutes, isRecommended, recommended, limit, deadline } = summary;
  const editable = summary.editable && !busy;
  const time =
    minutes === null
      ? t('planCoach.summaryWorking')
      : t(isRecommended ? 'planCoach.summaryMinutesRecommended' : 'planCoach.summaryMinutes', {
          minutes,
        });
  const items = (
    <>
      <Item
        testID="draft-words"
        icon="book-outline"
        label={t('planCoach.cardWords', { count: words.words, name: words.name })}
      />
      <Item
        testID="draft-time"
        kind="plan"
        icon="time-outline"
        label={time}
        hint={t('planCoach.summaryChangeTime')}
        disabled={!editable}
        onPress={onChangeTime}
      />
      {limit !== null ? (
        <Item
          testID="draft-limit"
          kind="limit"
          icon="speedometer-outline"
          label={t('planCoach.summaryLimit', { minutes: limit })}
        />
      ) : null}
      <Item
        testID="draft-deadline"
        icon="calendar-outline"
        label={
          deadline
            ? t('planCoach.summaryDeadline', { date: formatDay(deadline) })
            : t('planCoach.summaryNoDeadline')
        }
        hint={t('planCoach.summaryChangeDeadline')}
        disabled={!editable}
        onPress={onChangeDeadline}
      />
      {recommended !== null ? (
        <Item
          testID="draft-recommended"
          kind="note"
          icon="star-outline"
          label={t('planCoach.summaryRecommended', { minutes: recommended })}
        />
      ) : null}
    </>
  );
  return (
    <View testID="draft-summary" className="gap-1.5 border-t border-line bg-surface py-2">
      {compact ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-2 px-3"
        >
          {items}
        </ScrollView>
      ) : (
        <>
          <Text className="px-4 text-xs text-inkMuted">{t('planCoach.summaryTitle')}</Text>
          <View className="flex-row flex-wrap gap-2 px-3">{items}</View>
        </>
      )}
    </View>
  );
}

const STYLES = {
  /** The plan's daily time: what the learner would study. */
  plan: { box: 'bg-ink', text: 'font-semibold text-surface', icon: colors.surface },
  /** The learner's limit: a bound, not a time. */
  limit: { box: 'border border-ink bg-surface', text: 'text-ink', icon: colors.ink },
  /** The recommendation next to a time that differs from it. */
  note: { box: '', text: 'text-inkMuted', icon: colors.subtle },
  value: { box: 'bg-field', text: 'text-ink', icon: colors.subtle },
} as const;

/** One value; with `onPress`, a button that changes it. */
function Item({
  testID,
  icon,
  label,
  kind = 'value',
  hint,
  disabled = false,
  onPress,
}: {
  testID: string;
  icon: Icon;
  label: string;
  kind?: keyof typeof STYLES;
  hint?: string;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const style = STYLES[kind];
  const content = (
    <>
      <Ionicons name={icon} size={14} color={style.icon} />
      <Text className={`text-sm ${style.text}`}>{label}</Text>
    </>
  );
  const box = `flex-row items-center gap-1 rounded-full px-2.5 py-1 ${style.box}`;
  if (!onPress) {
    return (
      <View testID={testID} className={box}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      className={`${box} active:opacity-60 ${disabled ? 'opacity-50' : ''}`}
    >
      {content}
      <Ionicons name="chevron-forward" size={12} color={style.icon} />
    </Pressable>
  );
}
