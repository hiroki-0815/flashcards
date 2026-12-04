import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Animated, Pressable, ScrollView, Text, View } from 'react-native';

import { SpeakButton } from '@/components/ui/SpeakButton';
import type { Card } from '@/features/cards/cardService';
import { RomajiLine } from '@/features/cards/components/RomajiLine';
import { spokenForm } from '@/lib/speech';

import { useCardProgress } from '../useGrading';

type Props = { card: Card; flipped: boolean; onFlip: () => void };

/**
 * One flashcard. Front: the word only, so the learner tests themselves. Back: reading,
 * meaning, examples and notes. Tap anywhere to turn it. The turn animation is skipped when
 * the iPhone's Reduce Motion setting is on.
 */
export function FlipCard({ card, flipped, onFlip }: Props) {
  const { t } = useTranslation();
  // 0 = squeezed to a line, 1 = full width: each new side opens out like a turning card.
  const [turn] = useState(() => new Animated.Value(1));
  // The transform exists only while animating. A transformed view at rest made iOS draw the
  // card as a blurry image (with a 3D tilt it never went back to sharp text).
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduceMotion) => {
      if (cancelled || reduceMotion) return;
      setAnimating(true);
      turn.setValue(0);
      Animated.timing(turn, { toValue: 1, duration: 180, useNativeDriver: true }).start(() => {
        if (!cancelled) setAnimating(false);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [turn, flipped, card.id]);

  return (
    <Pressable
      onPress={onFlip}
      accessibilityRole="button"
      accessibilityHint={flipped ? t('study.tapToHide') : t('study.tapToShow')}
      className="flex-1"
    >
      <Animated.View
        className="flex-1 rounded-3xl border border-line bg-surface"
        // Animated transform: Tailwind classes can't express a running animation.
        style={animating ? { transform: [{ scaleX: turn }] } : undefined}
      >
        {flipped ? <Back card={card} /> : <Front card={card} />}
      </Animated.View>
    </Pressable>
  );
}

function Front({ card }: { card: Card }) {
  const { t } = useTranslation();
  return (
    <View testID="card-front" className="flex-1 items-center justify-center gap-6 p-6">
      <Text testID="card-term" className="text-center text-5xl font-bold text-ink">
        {card.term}
      </Text>
      <Text className="text-base text-subtle">{t('study.tapToShow')}</Text>
    </View>
  );
}

function Back({ card }: { card: Card }) {
  const { t } = useTranslation();
  const { reps } = useCardProgress(card.id);
  return (
    // Long answers scroll; a short tap still turns the card back.
    // Centered like the front; a long answer grows past the card and scrolls.
    <ScrollView
      testID="card-back"
      contentContainerClassName="flex-grow items-center justify-center gap-5 p-6"
    >
      <Text testID="try-number" className="text-sm text-subtle">
        {t('study.tryNumber', { count: reps + 1 })}
      </Text>
      <View className="items-center gap-1">
        <Text className="text-center text-4xl font-bold text-ink">{card.term}</Text>
        {card.reading ? (
          <Text className="text-center text-xl text-inkMuted">{card.reading}</Text>
        ) : null}
        <RomajiLine
          text={card.term}
          reading={card.reading}
          language={card.language}
          className="text-center text-lg"
        />
      </View>
      <SpeakButton
        text={spokenForm(card.term, card.reading, card.language)}
        language={card.language}
      />
      {card.meaning ? <Text className="text-center text-2xl text-ink">{card.meaning}</Text> : null}
      {card.examples.length > 0 ? (
        <View className="items-center gap-3">
          {card.examples.map((example, i) => (
            <View key={i} className="items-center gap-0.5">
              <View className="flex-row items-center gap-2">
                <Text className="shrink text-center text-lg text-ink">{example.sentence}</Text>
                <SpeakButton text={example.sentence} language={card.language} size="small" />
              </View>
              <RomajiLine
                text={example.sentence}
                reading={example.reading ?? null}
                language={card.language}
                className="text-center text-sm"
              />
              {example.translation ? (
                <Text className="text-center text-base text-inkMuted">{example.translation}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {card.nuance ? (
        <Text className="text-center text-base text-inkMuted">
          {t('study.nuance')}: {card.nuance}
        </Text>
      ) : null}
      {card.notes ? (
        <Text className="text-center text-base text-inkMuted">{card.notes}</Text>
      ) : null}
    </ScrollView>
  );
}
