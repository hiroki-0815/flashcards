import { Pressable, Text } from 'react-native';

/**
 * A rounded choice. `role`: radio for one of several, checkbox for several at once.
 * `testID` and `accessibilityLabel` are optional.
 */
export function Chip({
  label,
  selected,
  onPress,
  role = 'radio',
  disabled = false,
  testID,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  role?: 'radio' | 'checkbox' | 'button';
  disabled?: boolean;
  testID?: string;
  /** What VoiceOver says, when the label alone is a symbol (e.g. ‹). */
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={role === 'button' ? { disabled } : { checked: selected, disabled }}
      className={`items-center rounded-full px-4 py-2.5 active:opacity-70 ${selected ? 'bg-ink' : 'bg-surface'} ${disabled ? 'opacity-40' : ''}`}
    >
      <Text className={`text-base ${selected ? 'font-semibold text-surface' : 'text-ink'}`}>
        {label}
      </Text>
    </Pressable>
  );
}
