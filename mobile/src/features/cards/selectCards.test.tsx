// Task 3.4: choose several cards in a list, then move or delete them together.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Alert, Text, type AlertButton } from 'react-native';

import FolderRoute from '@/app/folder/[id]/index';
import FolderPickScreen from '@/app/folder/pick';
import InboxScreen from '@/app/inbox';
import { databaseChanged } from '@/db/testChangeListeners';
import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { createFolder, deleteFolder } from '@/features/library/folderService';
import { getProgress, gradeCard } from '@/features/study/reviewService';
import { getToastMessage } from '@/lib/toast';
import '@/lib/i18n';

import { createCard, getCard, listCards } from './cardService';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);

let db: Db;
let alertSpy: jest.SpyInstance;

beforeEach(async () => {
  ({ db } = await createTestDrizzle());
  mockDb.current = db;
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

async function openInbox() {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <Text>home</Text>,
      inbox: InboxScreen,
      'folder/[id]/index': FolderRoute,
      'folder/pick': FolderPickScreen,
      'card/[id]/index': () => <Text>card screen</Text>,
    },
    { initialUrl: '/inbox' },
  );
  await act(async () => {});
}

const press = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await act(async () => {});
};
const checkbox = (term: string) => screen.getByRole('checkbox', { name: new RegExp(term) });
const tick = async (term: string) => {
  await fireEvent.press(checkbox(term));
  await act(async () => {});
};
const inboxTerms = () => listCards(db, null, 'ja').map((c) => c.term);
async function confirmAlert(text: string) {
  const button = (alertSpy.mock.lastCall?.[2] as AlertButton[]).find((b) => b.text === text)!;
  await act(async () => button.onPress?.());
}

test('Select turns rows into checkboxes; tapping a card then chooses it instead of opening it', async () => {
  createCard(db, { term: '改札' });
  createCard(db, { term: '切符' });
  await openInbox();
  await press('Select');
  expect(screen.getByText('0 selected')).toBeOnTheScreen();
  await tick('改札');
  expect(checkbox('改札')).toBeChecked();
  expect(checkbox('切符')).not.toBeChecked();
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  expect(screen).toHavePathname('/inbox'); // did not open the card
  await tick('改札');
  expect(checkbox('改札')).not.toBeChecked();
});

test('a long press on a card starts choosing with that card', async () => {
  createCard(db, { term: '改札' });
  await openInbox();
  await fireEvent(screen.getByText('改札'), 'longPress');
  await act(async () => {});
  expect(checkbox('改札')).toBeChecked();
});

test('Move and Delete stay disabled until a card is chosen', async () => {
  createCard(db, { term: '改札' });
  await openInbox();
  await press('Select');
  expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await tick('改札');
  expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled();
});

test('Select all chooses every card, then turns into Deselect all', async () => {
  createCard(db, { term: '改札' });
  createCard(db, { term: '切符' });
  await openInbox();
  await press('Select');
  await press('Select all');
  expect(screen.getByText('2 selected')).toBeOnTheScreen();
  await press('Deselect all');
  expect(screen.getByText('0 selected')).toBeOnTheScreen();
});

test('Done leaves choosing without changing anything', async () => {
  createCard(db, { term: '改札' });
  await openInbox();
  await press('Select');
  await tick('改札');
  await press('Done');
  expect(screen.queryByTestId('selection-bar')).toBeNull();
  expect(screen.getByRole('button', { name: /改札/ })).toBeOnTheScreen();
  expect(inboxTerms()).toEqual(['改札']);
});

test('the chosen cards move to the picked folder together, keeping their progress', async () => {
  const station = createFolder(db, '駅');
  const a = createCard(db, { term: '改札' });
  createCard(db, { term: '切符' });
  createCard(db, { term: '傘' });
  gradeCard(db, a.id, 'good');
  const before = getProgress(db, a.id);
  await openInbox();
  await press('Select');
  await tick('改札');
  await tick('切符');
  await press('Move');
  expect(screen).toHavePathname('/folder/pick');
  await press('駅');
  await databaseChanged('cards');
  expect(screen).toHavePathname('/inbox');
  expect(getToastMessage()).toBe('Moved 2 cards to 駅');
  expect(inboxTerms()).toEqual(['傘']);
  expect(
    listCards(db, station.id, 'ja')
      .map((c) => c.term)
      .sort(),
  ).toEqual(['切符', '改札']);
  expect(getProgress(db, a.id)).toEqual(before);
  expect(screen.queryByTestId('selection-bar')).toBeNull(); // choosing ends after moving
});

test('cancelling the folder picker moves nothing and keeps the choice', async () => {
  createFolder(db, '駅');
  createCard(db, { term: '改札' });
  await openInbox();
  await press('Select');
  await tick('改札');
  await press('Move');
  await press('Cancel');
  expect(inboxTerms()).toEqual(['改札']);
  expect(checkbox('改札')).toBeChecked();
});

test('if the picked folder was deleted meanwhile, nothing moves and it says so', async () => {
  const station = createFolder(db, '駅');
  createCard(db, { term: '改札' });
  await openInbox();
  await press('Select');
  await tick('改札');
  await press('Move');
  deleteFolder(db, station.id);
  await press('駅');
  expect(inboxTerms()).toEqual(['改札']);
  expect(getToastMessage()).toBe('This folder no longer exists.');
});

test('deleting asks first, with how many cards, and then deletes only the chosen ones', async () => {
  const a = createCard(db, { term: '改札' });
  const b = createCard(db, { term: '切符' });
  createCard(db, { term: '傘' });
  await openInbox();
  await press('Select');
  await tick('改札');
  await tick('切符');
  await press('Delete');
  expect(alertSpy).toHaveBeenLastCalledWith(
    'Delete 2 cards?',
    'They and their review progress will be removed from your library.',
    expect.any(Array),
  );
  expect(inboxTerms()).toHaveLength(3); // nothing yet
  await confirmAlert('Delete');
  await databaseChanged('cards');
  expect(getCard(db, a.id)).toBeNull();
  expect(getCard(db, b.id)).toBeNull();
  expect(inboxTerms()).toEqual(['傘']);
  expect(getToastMessage()).toBe('Deleted 2 cards');
});

test('cancelling the delete question deletes nothing', async () => {
  createCard(db, { term: '改札' });
  await openInbox();
  await press('Select');
  await tick('改札');
  await press('Delete');
  await confirmAlert('Cancel');
  expect(inboxTerms()).toEqual(['改札']);
});

test('a chosen card deleted elsewhere drops out of the count', async () => {
  const a = createCard(db, { term: '改札' });
  createCard(db, { term: '切符' });
  await openInbox();
  await press('Select');
  await press('Select all');
  expect(screen.getByText('2 selected')).toBeOnTheScreen();
  const { deleteCard } = jest.requireActual('./cardService');
  deleteCard(db, a.id);
  await databaseChanged('cards');
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
});

test('choosing works in a folder too, and only lists that folder’s cards', async () => {
  const station = createFolder(db, '駅');
  createCard(db, { term: '改札', folderId: station.id });
  createCard(db, { term: '傘' });
  await renderRouter(
    {
      _layout: () => <Stack />,
      'folder/[id]/index': FolderRoute,
      'folder/pick': FolderPickScreen,
    },
    { initialUrl: `/folder/${station.id}` },
  );
  await act(async () => {});
  await press('Select');
  await press('Select all');
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  await press('Move');
  await press('Inbox');
  expect(
    listCards(db, null, 'ja')
      .map((c) => c.term)
      .sort(),
  ).toEqual(['傘', '改札']);
  await databaseChanged('cards');
  expect(screen.queryByText('改札')).toBeNull(); // it left this folder's list
});
