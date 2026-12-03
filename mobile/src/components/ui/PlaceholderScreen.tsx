import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

type Props = { message: string; children?: ReactNode };

/** Temporary body for screens whose feature isn't built yet. */
export function PlaceholderScreen({ message, children }: Props) {
  return (
    <View className="flex-1 items-center justify-center bg-surface px-6">
      <Text className="text-center text-base text-inkMuted">{message}</Text>
      {children}
    </View>
  );
}
