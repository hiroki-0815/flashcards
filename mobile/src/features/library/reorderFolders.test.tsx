// Task 3.6: reorder subfolders inside a folder, in place. Dragging needs a real touch screen;
// the drag list is mocked as a FlatList (jest.setup.ts) and drops are simulated as the library
// reports them. VoiceOver's Move up / Move down actions are exercised directly.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Alert, Text } from 'react-native';
import * as reorderable from 'react-native-reorderable-list';

import FolderRoute from '@/app/folder/[id]/index';
import { databaseChanged } from '@/db/testChangeListeners';
import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { createCard } from '@/features/cards/cardService';
import '@/lib/i18n';

import { createFolder, getFolderTree } from './folderService';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);

let db: Db;
let sqlite: DatabaseSync;
let alertSpy: jest.SpyInstance;
beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

const drop = (
  reorderable as unknown as { __simulateDrop: (d: { from: number; to: number }) => void }
).__simulateDrop;

async function openFolder(id: string) {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <Text>home</Text>,
      'folder/[id]/index': FolderRoute,
    },
    { initialUrl: `/folder/${id}` },
  );
  await act(async () => {});
}

/** The station folder with subfolders X, Y, Z (A–Z) and one card of its own. */
function station() {
  const parent = createFolder(db, '駅');
  ['X', 'Y', 'Z'].forEach((n) => createFolder(db, n, new Date(), 'ja', parent.id));
  createCard(db, { term: '改札', folderId: parent.id });
  return parent;
}
const subNames = () => getFolderTree(db, 'ja')[0].children.map((f) => f.name);
const rowNamed = (name: string) =>
  screen
    .getAllByTestId('library-row')
    .find((r) => within(r).getByTestId('library-row-name').props.children === name)!;
const shownSubfolders = () =>
  screen
    .getAllByTestId('library-row')
    .map((r) => within(r).getByTestId('library-row-name').props.children);

test('subfolders have a ≡ drag handle once there are two', async () => {
  const parent = createFolder(db, '駅');
  createFolder(db, 'X', new Date(), 'ja', parent.id);
  await openFolder(parent.id);
  expect(screen.queryByTestId('drag-handle')).toBeNull();
  createFolder(db, 'Y', new Date(), 'ja', parent.id);
  await databaseChanged('folders');
  expect(screen.getAllByTestId('drag-handle')).toHaveLength(2);
});

test('dragging a subfolder saves its new place, right in the folder', async () => {
  const parent = station();
  await openFolder(parent.id);
  await act(async () => drop({ from: 0, to: 2 }));
  await databaseChanged('folders');
  expect(subNames()).toEqual(['Y', 'Z', 'X']);
  expect(shownSubfolders()).toEqual(['Y', 'Z', 'X']);
});

test('a subfolder dropped among the cards goes to the last folder place', async () => {
  const parent = station();
  await openFolder(parent.id);
  await act(async () => drop({ from: 0, to: 5 })); // past the section and the card
  expect(subNames()).toEqual(['Y', 'Z', 'X']);
});

test('dropping a subfolder where it started saves nothing', async () => {
  const parent = station();
  await openFolder(parent.id);
  await act(async () => drop({ from: 1, to: 1 }));
  const orders = sqlite.prepare('SELECT sort_order FROM folders').all() as { sort_order: number }[];
  expect(orders.every((r) => r.sort_order === 0)).toBe(true); // still never reordered
});

test('a drag that starts on a card (cards have no handle) changes nothing', async () => {
  const parent = station();
  await openFolder(parent.id);
  await act(async () => drop({ from: 4, to: 0 }));
  expect(subNames()).toEqual(['X', 'Y', 'Z']);
});

test('VoiceOver: the first subfolder can only move down, the last only up', async () => {
  const parent = station();
  await openFolder(parent.id);
  const names = (name: string) =>
    (rowNamed(name).props.accessibilityActions as { name: string }[]).map((a) => a.name);
  expect(names('X')).toEqual(['moveDown']);
  expect(names('Y')).toEqual(['moveUp', 'moveDown']);
  expect(names('Z')).toEqual(['moveUp']);
});

test('VoiceOver: Move up / Move down moves the subfolder and saves', async () => {
  const parent = station();
  await openFolder(parent.id);
  await fireEvent(rowNamed('X'), 'accessibilityAction', {
    nativeEvent: { actionName: 'moveDown' },
  });
  await databaseChanged('folders');
  expect(subNames()).toEqual(['Y', 'X', 'Z']);
  await fireEvent(rowNamed('Z'), 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } });
  expect(subNames()).toEqual(['Y', 'Z', 'X']);
});

test('reordering subfolders leaves the top level alone', async () => {
  const parent = station();
  createFolder(db, '食べ物');
  await openFolder(parent.id);
  await act(async () => drop({ from: 0, to: 1 }));
  expect(getFolderTree(db, 'ja').map((f) => f.name)).toEqual(['食べ物', '駅']);
});

test('the folder’s own cards still show below its subfolders', async () => {
  const parent = station();
  await openFolder(parent.id);
  expect(screen.getByText('改札')).toBeOnTheScreen();
});

test('long-pressing a subfolder row still opens its menu', async () => {
  const parent = station();
  await openFolder(parent.id);
  await fireEvent(rowNamed('Y'), 'longPress');
  expect(alertSpy).toHaveBeenLastCalledWith('Y', undefined, expect.any(Array));
});
