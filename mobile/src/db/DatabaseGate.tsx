import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { db } from './client';
import migrations from './migrations/migrations';

type Props = { children: ReactNode };

/**
 * Applies pending Drizzle migrations to the local database before rendering the app,
 * so every screen can assume the schema is up to date.
 */
export function DatabaseGate({ children }: Props) {
  const { success, error } = useMigrations(db, migrations);

  if (error) {
    return (
      <View className="flex-1 items-center justify-center bg-white px-6">
        <Text className="text-lg font-bold text-red-600">Database error</Text>
        <Text className="mt-2 text-center text-slate-600">{error.message}</Text>
      </View>
    );
  }

  // Migrations take milliseconds; render nothing until they finish.
  if (!success) return null;

  return children;
}
