import { useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getToastMessage, subscribeToast } from '@/lib/toast';

/** Renders the current toast at the top of the screen. Mount once, above all screens. */
export function ToastHost() {
  const message = useSyncExternalStore(subscribeToast, getToastMessage);

  return (
    <SafeAreaView edges={['top']} pointerEvents="none" className="absolute left-0 right-0 top-0 items-center">
      {message ? (
        <Animated.View key={message} entering={FadeInUp} exiting={FadeOutUp}>
          <View accessibilityLiveRegion="polite" className="mt-2 rounded-full bg-ink px-5 py-3 shadow-lg">
            <Text className="text-base font-medium text-surface">{message}</Text>
          </View>
        </Animated.View>
      ) : null}
    </SafeAreaView>
  );
}
