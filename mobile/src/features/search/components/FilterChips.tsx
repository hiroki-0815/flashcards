import { Pressable, ScrollView, Text } from 'react-native';

export type Chip<T> = { value: T; label: string };

/** One row of choices that scrolls sideways; exactly one is selected. */
export function FilterChips<T>({
  label,
  chips,
  selected,
  onSelect,
}: {
  /** What the row chooses, for VoiceOver (e.g. "Status"). */
  label: string;
  chips: Chip<T>[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      contentContainerClassName="gap-2 px-4"
      keyboardShouldPersistTaps="handled"
    >
      {chips.map((chip) => {
        const isSelected = chip.value === selected;
        return (
          <Pressable
            key={String(chip.value)}
            onPress={() => onSelect(chip.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: isSelected }}
            className={`rounded-full px-3.5 py-1.5 active:opacity-80 ${
              isSelected ? 'bg-ink' : 'border border-line bg-surface'
            }`}
          >
            <Text className={`text-sm font-semibold ${isSelected ? 'text-surface' : 'text-ink'}`}>
              {chip.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
