import type { ComponentRef, Ref } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';

import colors from '@/theme/colors';

export type TextFieldRef = ComponentRef<typeof TextInput>;

type Props = TextInputProps & { label?: string; ref?: Ref<TextFieldRef> };

/** A labelled text input. Pass any TextInput prop (value, onChangeText, multiline, …). */
export function TextField({ label, multiline, className, ref, ...input }: Props) {
  return (
    <View className="gap-1.5">
      {label ? <Text className="text-sm font-medium text-inkMuted">{label}</Text> : null}
      <TextInput
        ref={ref}
        multiline={multiline}
        placeholderTextColor={colors.subtle}
        className={`rounded-xl bg-field px-4 py-3 text-base text-ink ${multiline ? 'min-h-24' : ''} ${className ?? ''}`}
        textAlignVertical={multiline ? 'top' : 'center'}
        {...input}
      />
    </View>
  );
}
