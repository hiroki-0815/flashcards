// Test-only stand-in for expo-sqlite's change notifications, which need the native module.
// Use in a test file:
//   jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);
// and call `databaseChanged('cards')` after a write, as the phone would.
import { act } from '@testing-library/react-native';

type ChangeListener = (event: { tableName: string }) => void;

const listeners = new Set<ChangeListener>();

export const expoSqliteMock = {
  addDatabaseChangeListener: (listener: ChangeListener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  },
};

export async function databaseChanged(...tableNames: string[]) {
  await act(async () => {
    for (const tableName of tableNames) listeners.forEach((listener) => listener({ tableName }));
  });
}
