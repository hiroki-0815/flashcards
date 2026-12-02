// TEMPORARY (Tasks 1.2–1.3): proves the schema works on the device. Remove in Phase 2.
import { count, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Pressable, Text, View } from 'react-native';

import { db } from './client';
import { newId } from './ids';
import { cards, reviewStates } from './schema';

const SAMPLE_TERMS = ['改札', '駅', '電車', '乗り換え', '終点'];

function addTestCard(n: number) {
  const term = SAMPLE_TERMS[n % SAMPLE_TERMS.length];
  const cardId = newId();
  db.transaction((tx) => {
    tx.insert(cards).values({ id: cardId, term, termNormalized: term }).run();
    tx.insert(reviewStates).values({ cardId, due: new Date() }).run();
  });
}

export function DevDatabasePanel() {
  const { data, error } = useLiveQuery(
    db.select({ value: count() }).from(cards).where(isNull(cards.deletedAt)),
  );
  const total = data[0]?.value ?? 0;

  return (
    <View className="mt-8 items-center">
      <Text className="text-sm text-slate-400">
        {error ? `DB error: ${error.message}` : `Database ready · ${total} cards`}
      </Text>
      <Pressable
        onPress={() => addTestCard(total)}
        className="mt-3 rounded-full bg-slate-900 px-5 py-2 active:opacity-70"
      >
        <Text className="font-semibold text-white">Add test card</Text>
      </Pressable>
    </View>
  );
}
