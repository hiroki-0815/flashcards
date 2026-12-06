import { useEffect, useState, type ReactNode } from 'react';
import { Animated } from 'react-native';

import { useReduceMotion } from './useReduceMotion';

/** Fades a new chat bubble in while it rises a little into place (still with Reduce Motion). */
export function SlideIn({ children, className }: { children: ReactNode; className?: string }) {
  const still = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      progress.setValue(1);
      return;
    }
    Animated.timing(progress, { toValue: 1, duration: 240, useNativeDriver: true }).start();
  }, [progress, still]);
  return (
    <Animated.View
      className={className}
      // Animated values: Tailwind classes can't change over time.
      style={{
        opacity: progress,
        transform: [
          { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}
