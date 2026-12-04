// Task 3.1b: choose where a new card goes (Inbox by default, an existing folder, or a folder
// created on the spot). Real New card and folder-pick screens, router and SQLite database.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import NewCardScreen from '@/app/card/new';
import FolderPickScreen from '@/app/folder/pick';
import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { listCards } from '@/features/cards/cardService';
import { getToastMessage } from '@/lib/toast';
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

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  mockDb.current = db;
});

async function openNewCard(url = '/card/new') {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <Text>home</Text>,
      'card/new': NewCardScreen,
      'folder/pick': FolderPickScreen,
      'folder/[id]/index': () => <Text>folder screen</Text>,
    },
    { initialUrl: '/' },
  );
  await testRouter.push(url);
  await act(async () => {});
}

const destination = () => screen.getByRole('button', { name: /^Save to:/ });

async function openPicker() {
  await fireEvent.press(destination());
  await act(async () => {});
  expect(screen).toHavePathname('/folder/pick');
}

/** Picks a place in the picker; the form comes back with the choice applied. */
async function choose(name: string) {
  await fireEvent.press(screen.getByRole('button', { name }));
  await act(async () => {});
  expect(screen).toHavePathname('/card/new');
}

async function saveCard(term: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), term);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
}

test('without a choice, a new card goes to the Inbox', async () => {
  createFolder(db, 'Station');
  await openNewCard();
  expect(destination()).toHaveAccessibleName('Save to: Inbox');
  await saveCard('駅');
  expect(listCards(db, null).map((c) => c.term)).toEqual(['駅']);
});

test('the picker lists the Inbox first, then folders by name, with the current choice checked', async () => {
  createFolder(db, 'Station');
  createFolder(db, 'food');
  await openNewCard();
  await openPicker();
  const inbox = screen.getByRole('button', { name: 'Inbox' });
  expect(inbox).toBeSelected();
  expect(screen.getByRole('button', { name: 'Station' })).not.toBeSelected();
  const places = new Set(['Inbox', 'food', 'Station']);
  const order = screen
    .getAllByRole('button')
    .map((button) => button.props.accessibilityLabel as string)
    .filter((label) => places.has(label));
  expect(order).toEqual(['Inbox', 'food', 'Station']);
});

test('choosing a folder saves the card there, and the message says where', async () => {
  const station = createFolder(db, 'Station');
  await openNewCard();
  await openPicker();
  await choose('Station');
  expect(destination()).toHaveAccessibleName('Save to: Station');

  await saveCard('改札');
  expect(listCards(db, station.id).map((c) => c.term)).toEqual(['改札']);
  expect(listCards(db, null)).toEqual([]);
  expect(getToastMessage()).toBe('Saved “改札” to Station');
});

test('a form opened from a folder can still send the card to the Inbox', async () => {
  const station = createFolder(db, 'Station');
  await openNewCard(`/card/new?folderId=${station.id}`);
  expect(destination()).toHaveAccessibleName('Save to: Station');
  await openPicker();
  await choose('Inbox');
  await saveCard('駅');
  expect(listCards(db, null).map((c) => c.term)).toEqual(['駅']);
  expect(listCards(db, station.id)).toEqual([]);
});

test('a folder created in the picker is selected and receives the card', async () => {
  await openNewCard();
  await openPicker();
  await fireEvent.press(screen.getByRole('button', { name: 'New folder' }));
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. 駅'), ' 駅 ');
  await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
  await act(async () => {});
  expect(screen).toHavePathname('/card/new');
  expect(destination()).toHaveAccessibleName('Save to: 駅');

  await saveCard('改札');
  const [folder] = getFolderTree(db, 'ja');
  expect(folder).toMatchObject({ name: '駅', cardCount: 1 });
});

test('a taken name in the picker shows a message, creates nothing and keeps the choice', async () => {
  createFolder(db, 'Station');
  await openNewCard();
  await openPicker();
  await fireEvent.press(screen.getByRole('button', { name: 'New folder' }));
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. 駅'), 'STATION');
  await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
  expect(screen.getByText('A folder with this name already exists.')).toBeTruthy();
  expect(getFolderTree(db, 'ja')).toHaveLength(1);

  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await act(async () => {});
  expect(screen).toHavePathname('/card/new');
  expect(destination()).toHaveAccessibleName('Save to: Inbox');
});

test('cancelling the picker keeps the previous choice', async () => {
  const station = createFolder(db, 'Station');
  await openNewCard(`/card/new?folderId=${station.id}`);
  await openPicker();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await act(async () => {});
  expect(screen).toHavePathname('/card/new');
  expect(destination()).toHaveAccessibleName('Save to: Station');
});

test('choosing a folder alone is not "unsaved input": Close does not ask', async () => {
  const station = createFolder(db, 'Station');
  await openNewCard();
  await openPicker();
  await choose(station.name);
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen).toHavePathname('/');
});

test('the picker shows subfolders under their parent, and a subfolder can be chosen', async () => {
  const station = createFolder(db, '駅');
  const transfer = createFolder(db, '乗り換え', new Date(), 'ja', station.id);
  createFolder(db, '食べ物');
  await openNewCard();
  await openPicker();
  const order = screen
    .getAllByRole('button')
    .map((b) => b.props.accessibilityLabel)
    .filter((l) => ['Inbox', '駅', '乗り換え', '食べ物'].includes(l));
  // Top level by name (食 sorts before 駅), each followed by its own subfolders.
  expect(order).toEqual(['Inbox', '食べ物', '駅', '乗り換え']);
  await choose('乗り換え');
  expect(destination()).toHaveAccessibleName('Save to: 乗り換え');
  expect(transfer.parentId).toBe(station.id);
});
