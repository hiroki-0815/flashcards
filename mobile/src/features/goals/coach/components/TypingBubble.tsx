import { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';

import { useReduceMotion } from './useReduceMotion';

/** Three dots that pulse one after another, like a chat partner typing. */
export function TypingBubble({
  accessibilityLabel,
  testID,
}: {
  accessibilityLabel: string;
  testID?: string;
}) {
  // With Reduce Motion on, the dots stay still.
  const still = useReduceMotion();
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0.3)));
  useEffect(() => {
    if (still) return;
    const pulse = Animated.loop(
      Animated.stagger(
        160,
        dots.map((dot) =>
          Animated.sequence([
            Animated.timing(dot, { toValue: 1, duration: 280, useNativeDriver: true }),
            Animated.timing(dot, { toValue: 0.3, duration: 280, useNativeDriver: true }),
          ]),
        ),
      ),
    );
    pulse.start();
    return () => pulse.stop();
  }, [dots, still]);
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={accessibilityLabel}
      className="flex-row items-center gap-1.5 self-start rounded-2xl bg-surface px-4 py-4"
    >
      {dots.map((dot, i) => (
        <Animated.View
          key={i}
          className="h-2 w-2 rounded-full bg-inkMuted"
          // An animated opacity: Tailwind classes can't change over time.
          style={{ opacity: dot }}
        />
      ))}
    </View>
  );
}
