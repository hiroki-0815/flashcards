// Task 3.3: move a card to another folder or the Inbox from the card screen, without
// touching its learning progress. Real screens, router and SQLite database.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import CardDetailScreen from '@/app/card/[id]/index';
import FolderPickScreen from '@/app/folder/pick';
import { databaseChanged } from '@/db/testChangeListeners';
import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { createFolder, deleteFolder } from '@/features/library/folderService';
import { getToastMessage } from '@/lib/toast';
import '@/lib/i18n';

import { createCard, getCard } from './cardService';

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

async function chooseInAlert(buttonText: string) {
  const buttons = alertSpy.mock.lastCall?.[2] as AlertButton[];
  const button = buttons.find((b) => b.text === buttonText);
  if (!button) throw new Error(`No "${buttonText}" button in alert`);
  await act(async () => button.onPress?.());
}

async function openCard(cardId: string) {
  await renderRouter(
    {
      _layout: () => <Stack />,
      'card/[id]/index': CardDetailScreen,
      'folder/pick': FolderPickScreen,
    },
    { initialUrl: `/card/${cardId}` },
  );
  await act(async () => {});
}

const location = () => screen.getByRole('button', { name: /^In / });

/** Opens the picker and chooses a place; the move then waits for confirmation. */
async function pick(place: string) {
  await fireEvent.press(location());
  await act(async () => {});
  expect(screen).toHavePathname('/folder/pick');
  await fireEvent.press(screen.getByRole('button', { name: place }));
  await act(async () => {});
}

async function moveTo(place: string) {
  await pick(place);
  await chooseInAlert('Move');
  await databaseChanged('cards');
}

const progressOf = (cardId: string) =>
  sqlite.prepare('SELECT * FROM review_states WHERE card_id = ?').get(cardId);

test('the card screen shows where the card is', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札', folderId: station.id });
  await openCard(card.id);
  expect(location()).toHaveAccessibleName('In Station');
});

test('moving to a folder: the card moves, the screen stays, the message says where', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札' });
  await openCard(card.id);
  expect(location()).toHaveAccessibleName('In Inbox');

  await moveTo('Station');
  expect(getCard(db, card.id)?.folderId).toBe(station.id);
  expect(screen).toHavePathname(`/card/${card.id}`);
  expect(location()).toHaveAccessibleName('In Station');
  expect(getToastMessage()).toBe('Moved “改札” to Station');
});

test('moving back to the Inbox works too', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札', folderId: station.id });
  await openCard(card.id);
  await moveTo('Inbox');
  expect(getCard(db, card.id)?.folderId).toBeNull();
  expect(getToastMessage()).toBe('Moved “改札” to Inbox');
});

test('moving keeps learning progress', async () => {
  createFolder(db, 'Station');
  const card = createCard(db, { term: '改札' });
  sqlite.prepare('UPDATE review_states SET reps = 4, state = 2 WHERE card_id = ?').run(card.id);
  const before = progressOf(card.id);
  await openCard(card.id);
  await moveTo('Station');
  expect(progressOf(card.id)).toEqual(before);
});

test('the picker marks the current folder', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札', folderId: station.id });
  await openCard(card.id);
  await fireEvent.press(location());
  await act(async () => {});
  expect(screen.getByRole('button', { name: 'Station' })).toBeSelected();
  expect(screen.getByRole('button', { name: 'Inbox' })).not.toBeSelected();
});

test('cancelling leaves the card where it was', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札', folderId: station.id });
  await openCard(card.id);
  await fireEvent.press(location());
  await act(async () => {});
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await act(async () => {});
  expect(getCard(db, card.id)?.folderId).toBe(station.id);
  expect(screen).toHavePathname(`/card/${card.id}`);
});

test('if the chosen folder was deleted meanwhile, the card stays and the user is told', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札' });
  await openCard(card.id);
  await fireEvent.press(location());
  await act(async () => {});
  deleteFolder(db, station.id); // e.g. on another screen, after the list was shown
  await fireEvent.press(screen.getByRole('button', { name: 'Station' }));
  await act(async () => {});
  await chooseInAlert('Move');
  expect(getCard(db, card.id)?.folderId).toBeNull();
  expect(getToastMessage()).toBe('This folder no longer exists.');
});

test('moving asks first; nothing moves until confirmed', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札' });
  await openCard(card.id);
  await pick('Station');
  expect(alertSpy).toHaveBeenCalledWith('Move “改札” to Station?', undefined, expect.any(Array));
  expect(getCard(db, card.id)?.folderId).toBeNull();
  await chooseInAlert('Move');
  expect(getCard(db, card.id)?.folderId).toBe(station.id);
});

test('cancelling the confirmation leaves the card where it was', async () => {
  createFolder(db, 'Station');
  const card = createCard(db, { term: '改札' });
  await openCard(card.id);
  await pick('Station');
  await chooseInAlert('Cancel');
  expect(getCard(db, card.id)?.folderId).toBeNull();
  expect(location()).toHaveAccessibleName('In Inbox');
});

test('picking the place the card is already in asks nothing', async () => {
  const station = createFolder(db, 'Station');
  const card = createCard(db, { term: '改札', folderId: station.id });
  await openCard(card.id);
  await pick('Station');
  expect(alertSpy).not.toHaveBeenCalled();
});
