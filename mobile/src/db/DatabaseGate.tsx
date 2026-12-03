import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { db, sqliteConnection } from './client';
import { migrateSafely } from './migrateSafely';
import migrations from './migrations/migrations';

type Props = {
  children: ReactNode;
  /** Runs after migrations, before the first screen (e.g. apply saved settings). */
  onReady?: () => void | Promise<void>;
};

/**
 * Applies pending Drizzle migrations to the local database before rendering the app,
 * so every screen can assume the schema is up to date.
 */
export function DatabaseGate({ children, onReady }: Props) {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    migrateSafely(sqliteConnection, () => migrate(db, migrations))
      .then(() => onReady?.())
      .then(() => setReady(true))
      .catch((e: unknown) => setError(e instanceof Error ? e : new Error(String(e))));
    // Runs once at startup; a new onReady later must not re-run migrations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <View className="flex-1 items-center justify-center bg-white px-6">
        <Text className="text-lg font-bold text-red-600">{t('database.errorTitle')}</Text>
        {/* Technical detail kept for bug reports; not translated on purpose. */}
        <Text className="mt-2 text-center text-slate-600">{error.message}</Text>
      </View>
    );
  }

  // Migrations take milliseconds; render nothing until they finish.
  if (!ready) return null;

  return children;
}
