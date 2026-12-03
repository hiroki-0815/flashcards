import { Text, View } from 'react-native';

import type { Card } from '../cardRepository';

type Props = { card: Pick<Card, 'term' | 'reading' | 'meaning'> };

/** One card in a list: the word, its reading, and the meaning on one line. */
export function CardListItem({ card }: Props) {
  return (
    <View testID="card-row" className="gap-0.5 px-5 py-3">
      <View className="flex-row items-baseline gap-2">
        <Text testID="card-term" className="shrink text-lg font-semibold text-ink" numberOfLines={1}>
          {card.term}
        </Text>
        {card.reading ? (
          <Text className="shrink text-sm text-inkMuted" numberOfLines={1}>
            {card.reading}
          </Text>
        ) : null}
      </View>
      {card.meaning ? (
        <Text className="text-base text-inkMuted" numberOfLines={1}>
          {card.meaning}
        </Text>
      ) : null}
    </View>
  );
}
