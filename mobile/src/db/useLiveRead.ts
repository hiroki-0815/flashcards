import { addDatabaseChangeListener } from 'expo-sqlite';
import { useEffect, useEffectEvent, useState } from 'react';

/**
 * Runs a synchronous read, and again whenever one of `tables` changes. Use it when a screen
 * combines several tables (e.g. folders with card counts): drizzle's useLiveQuery only
 * watches the query's main table. Pass what the read depends on as `key` (e.g. an id).
 */
export function useLiveRead<T>(read: () => T, tables: readonly string[], key = ''): T {
  const [state, setState] = useState(() => ({ key, value: read() }));
  const refresh = useEffectEvent(() => setState({ key, value: read() }));
  const tableKey = tables.join(',');

  useEffect(() => {
    const watched = tableKey.split(',');
    const subscription = addDatabaseChangeListener(({ tableName }) => {
      if (watched.includes(tableName)) refresh();
    });
    return () => subscription.remove();
  }, [tableKey]);

  // A different key (e.g. another folder id): read again right away, during this render.
  if (state.key !== key) {
    const next = { key, value: read() };
    setState(next);
    return next.value;
  }
  return state.value;
}
