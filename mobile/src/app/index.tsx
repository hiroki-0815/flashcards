import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { db } from '@/db/client';
import { appSettings } from '@/db/schema';

export default function HomeScreen() {
  // Temporary (Task 1.1): proves the migrated table can be queried. Removed in Phase 2.
  const { data, error } = useLiveQuery(db.select().from(appSettings));

  return (
    <SafeAreaView className="flex-1 bg-white">
      <View className="flex-1 items-center justify-center px-6">
        <Text className="text-4xl font-bold text-slate-900">こんにちは</Text>
        <Text className="mt-2 text-lg text-slate-500">Hello, Flashcards!</Text>
        <Text className="mt-8 text-sm text-slate-400">
          {error ? `DB error: ${error.message}` : `Database ready · ${data.length} settings`}
        </Text>
      </View>
    </SafeAreaView>
  );
}
