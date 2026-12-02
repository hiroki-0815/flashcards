// TEMPORARY developer panel (Tasks 1.2–1.3), removed in Task 2.2. Not user-facing, so its
// text is intentionally not translated.
import { count, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Pressable, Text, View } from 'react-native';

import { createCard, deleteCard, listCards } from '@/features/flashcards/cardService';

import { db } from './client';
import { cards } from './schema';

// Includes half-width katakana and full-width letters to exercise normalization on Hermes.
const SAMPLE_TERMS = ['改札', 'ｶﾞｲｺｸｼﾞﾝ', 'ＪＲ線', '乗り換え', '終点'];

export function DevDatabasePanel() {
  const { data, error } = useLiveQuery(
    db.select({ value: count() }).from(cards).where(isNull(cards.deletedAt)),
  );
  const total = data[0]?.value ?? 0;
  const newest = total > 0 ? listCards(db, null)[0] : undefined;

  return (
    <View className="mt-8 items-center">
      <Text className="text-sm text-slate-400">
        {error ? `DB error: ${error.message}` : `Database ready · ${total} cards in Inbox`}
      </Text>
      {newest && (
        <Text className="mt-1 text-sm text-slate-400">
          Newest: {newest.term} → {newest.termNormalized}
        </Text>
      )}
      <View className="mt-3 flex-row gap-3">
        <Pressable
          onPress={() => createCard(db, { term: SAMPLE_TERMS[total % SAMPLE_TERMS.length] })}
          className="rounded-full bg-slate-900 px-5 py-2 active:opacity-70"
        >
          <Text className="font-semibold text-white">Add test card</Text>
        </Pressable>
        <Pressable
          disabled={!newest}
          onPress={() => newest && deleteCard(db, newest.id)}
          className="rounded-full border border-slate-300 px-5 py-2 active:opacity-70 disabled:opacity-40"
        >
          <Text className="font-semibold text-slate-700">Delete newest</Text>
        </Pressable>
      </View>
    </View>
  );
}
