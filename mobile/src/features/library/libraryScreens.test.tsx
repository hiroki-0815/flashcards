// End to end for Task 3.1: Library with the Inbox first, creating, renaming and deleting
// folders. Real screens, router and SQLite database. Simulated only: the native iOS alert and
// expo-sqlite's change notification.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import TabsLayout from '@/app/(tabs)/_layout';
import LibraryScreen from '@/app/(tabs)/library';
import FolderRoute from '@/app/folder/[id]/index';
import RenameFolderScreen from '@/app/folder/[id]/rename';
import NewFolderScreen from '@/app/folder/new';
import NewCardScreen from '@/app/card/new';
import InboxScreen from '@/app/inbox';
import { databaseChanged } from '@/db/testChangeListeners';
import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import { createCard, getCard, listCards } from '@/features/cards/cardService';
import '@/lib/i18n';

import { setLearningLanguage } from '@/features/settings/settingsService';

import { listRootFolderSummaries } from './folderRepository';
import { createFolder, deleteFolder, getFolder } from './folderService';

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

const empty = () => null;

async function renderLibrary() {
  await renderRouter(
    {
      _layout: () => <Stack />,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': empty,
      '(tabs)/library': LibraryScreen,
      '(tabs)/add': empty,
      '(tabs)/search': empty,
      '(tabs)/settings': empty,
      inbox: InboxScreen,
      'folder/new': NewFolderScreen,
      'folder/[id]/index': FolderRoute,
      'folder/[id]/rename': RenameFolderScreen,
      'card/new': NewCardScreen,
    },
    { initialUrl: '/library' },
  );
  await act(async () => {});
}

/** [name, count] for each Library row, top to bottom. */
const libraryRows = () =>
  screen
    .getAllByTestId('library-row')
    .map((row) => [
      within(row).getByTestId('library-row-name').props.children,
      within(row).getByTestId('library-row-count').props.children,
    ]);

async function chooseInAlert(buttonText: string) {
  const buttons = alertSpy.mock.lastCall?.[2] as AlertButton[];
  const button = buttons.find((b) => b.text === buttonText);
  if (!button) throw new Error(`No "${buttonText}" button in alert`);
  await act(async () => button.onPress?.());
}

describe('Library', () => {
  test('the Inbox is always first, then folders by name, each with its card count', async () => {
    const station = createFolder(db, 'Station');
    createFolder(db, 'food');
    createCard(db, { term: '駅' });
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: '終点', folderId: station.id });
    await renderLibrary();
    expect(libraryRows()).toEqual([
      ['Inbox', 1],
      ['food', 0],
      ['Station', 2],
    ]);
  });

  test('with no folders yet, the Library explains how to create them', async () => {
    await renderLibrary();
    expect(libraryRows()).toEqual([['Inbox', 0]]);
    expect(screen.getByText(/Create folders to organize your words/)).toBeTruthy();
  });

  test('counts update when a card is added elsewhere, without reopening', async () => {
    await renderLibrary();
    createCard(db, { term: '駅' });
    await databaseChanged('cards');
    expect(libraryRows()).toEqual([['Inbox', 1]]);
  });

  test('the Inbox has no rename/delete menu', async () => {
    await renderLibrary();
    await fireEvent(screen.getByText('Inbox'), 'longPress');
    expect(alertSpy).not.toHaveBeenCalled();
  });

  test('opening a folder shows only its cards', async () => {
    const station = createFolder(db, 'Station');
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: '駅' });
    await renderLibrary();
    await fireEvent.press(screen.getByText('Station'));
    await act(async () => {});
    expect(screen).toHavePathname(`/folder/${station.id}`);
    expect(screen.getByText('改札')).toBeTruthy();
    expect(screen.queryByText('駅')).toBeNull();
  });

  test('opening the Inbox shows only cards without a folder', async () => {
    const station = createFolder(db, 'Station');
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: '駅' });
    await renderLibrary();
    await fireEvent.press(screen.getByText('Inbox'));
    await act(async () => {});
    expect(screen).toHavePathname('/inbox');
    expect(screen.getByText('駅')).toBeTruthy();
    expect(screen.queryByText('改札')).toBeNull();
  });
});

describe('creating a folder', () => {
  async function openNewFolder() {
    await renderLibrary();
    await fireEvent.press(screen.getByTestId('new-folder-header'));
    await act(async () => {});
  }

  test('"New folder" is in the header, so it stays reachable with a long list', async () => {
    for (let i = 0; i < 40; i++) createFolder(db, `Folder ${i}`);
    await renderLibrary();
    const header = screen.getByTestId('new-folder-header');
    expect(header).toHaveAccessibleName('New folder');
    // Not part of the scrolling list (whose rows come and go as you scroll).
    expect(
      within(screen.getByTestId('library-list')).queryByTestId('new-folder-header'),
    ).toBeNull();
    await fireEvent.press(header);
    await act(async () => {});
    expect(screen).toHavePathname('/folder/new');
  });

  test('there is only one "New folder" button (in the header)', async () => {
    await renderLibrary();
    expect(screen.getAllByRole('button', { name: 'New folder' })).toHaveLength(1);
  });

  test('the name example follows the learning language, and the folder joins that library', async () => {
    setLearningLanguage(db, 'en');
    await openNewFolder();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Station'), 'Travel');
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    expect(listRootFolderSummaries(db, 'en').map((f) => f.name)).toEqual(['Travel']);
    expect(listRootFolderSummaries(db, 'ja')).toEqual([]);
  });

  test('a created folder appears in the Library', async () => {
    await openNewFolder();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 駅'), ' 駅 ');
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    await databaseChanged('folders');
    expect(screen).toHavePathname('/library');
    expect(libraryRows()).toEqual([
      ['Inbox', 0],
      ['駅', 0],
    ]);
  });

  test('Create is disabled while the name is blank', async () => {
    await openNewFolder();
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 駅'), '　');
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  test('a taken name shows a message and keeps the screen and the typed name', async () => {
    createFolder(db, 'Station');
    await openNewFolder();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 駅'), 'station');
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText('A folder with this name already exists.')).toBeTruthy();
    expect(screen).toHavePathname('/folder/new');
    expect(screen.getByDisplayValue('station')).toBeTruthy();
  });
});

describe('renaming and deleting', () => {
  test('long-press → Rename: the form starts with the current name and saving renames', async () => {
    const folder = createFolder(db, 'Station');
    await renderLibrary();
    await fireEvent(screen.getByText('Station'), 'longPress');
    await chooseInAlert('Rename');
    await act(async () => {});
    await fireEvent.changeText(screen.getByDisplayValue('Station'), '駅');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(getFolder(db, folder.id)?.name).toBe('駅');
  });

  test('deleting asks first and says how many cards will move to the Inbox', async () => {
    const folder = createFolder(db, 'Station');
    const cards = ['改札', '終点'].map((term) => createCard(db, { term, folderId: folder.id }));
    await renderLibrary();
    await fireEvent(screen.getByText('Station'), 'longPress');
    await chooseInAlert('Delete folder');

    expect(alertSpy).toHaveBeenLastCalledWith(
      'Delete “Station”?',
      'Its 2 cards will move to the Inbox.',
      expect.any(Array),
    );
    expect(getFolder(db, folder.id)).not.toBeNull(); // nothing happens before confirming

    await chooseInAlert('Delete');
    await databaseChanged('cards', 'folders');
    expect(getFolder(db, folder.id)).toBeNull();
    for (const card of cards) expect(getCard(db, card.id)?.folderId).toBeNull();
    expect(libraryRows()).toEqual([['Inbox', 2]]);
  });

  test('cancelling the delete keeps the folder and its cards', async () => {
    const folder = createFolder(db, 'Station');
    const card = createCard(db, { term: '改札', folderId: folder.id });
    await renderLibrary();
    await fireEvent(screen.getByText('Station'), 'longPress');
    await chooseInAlert('Delete folder');
    await chooseInAlert('Cancel');
    expect(getFolder(db, folder.id)).not.toBeNull();
    expect(getCard(db, card.id)?.folderId).toBe(folder.id);
  });

  test('deleting from inside the folder goes back to the Library', async () => {
    const folder = createFolder(db, 'Station');
    await renderLibrary();
    await fireEvent.press(screen.getByText('Station'));
    await act(async () => {});
    await fireEvent.press(screen.getByRole('button', { name: 'Folder actions' }));
    await chooseInAlert('Delete folder');
    expect(alertSpy).toHaveBeenLastCalledWith(
      'Delete “Station”?',
      'The folder is empty.',
      expect.any(Array),
    );
    await chooseInAlert('Delete');
    expect(getFolder(db, folder.id)).toBeNull();
    expect(screen).toHavePathname('/library');
  });
});

describe('adding a card from a folder', () => {
  async function openFolder(name: string) {
    await renderLibrary();
    await fireEvent.press(screen.getByText(name));
    await act(async () => {});
  }

  async function addCard(term: string) {
    await act(async () => {});
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), term);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await databaseChanged('cards');
  }

  test('an empty folder offers "Add card", and the new card goes into that folder', async () => {
    const folder = createFolder(db, 'Station');
    await openFolder('Station');
    await fireEvent.press(screen.getByText('Add card')); // the big button in the empty folder
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Save to: Station' })).toBeTruthy();

    await addCard('改札');
    expect(listCards(db, folder.id).map((c) => c.term)).toEqual(['改札']);
    expect(listCards(db, null)).toEqual([]);
    expect(screen).toHavePathname(`/folder/${folder.id}`);
    expect(screen.getByText('改札')).toBeTruthy();
  });

  test('a folder that already has cards can add more from the header', async () => {
    const folder = createFolder(db, 'Station');
    createCard(db, { term: '駅', folderId: folder.id });
    await openFolder('Station');
    await fireEvent.press(screen.getByRole('button', { name: 'Add card' }));
    await addCard('改札');
    expect(
      listCards(db, folder.id)
        .map((c) => c.term)
        .sort(),
    ).toEqual(['改札', '駅'].sort());
  });

  test('if the folder is deleted while the form is open, saving shows an error and keeps the input', async () => {
    const folder = createFolder(db, 'Station');
    await openFolder('Station');
    await fireEvent.press(screen.getByText('Add card')); // the big button in the empty folder
    await act(async () => {});
    deleteFolderElsewhere(folder.id);
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('This folder no longer exists.')).toBeTruthy();
    expect(screen.getByDisplayValue('改札')).toBeTruthy();
    expect(listCards(db, null)).toEqual([]);
  });

  test('the Inbox screen adds cards to the Inbox and says so', async () => {
    await renderLibrary();
    await fireEvent.press(screen.getByText('Inbox'));
    await act(async () => {});
    await fireEvent.press(screen.getByText('Add card'));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Save to: Inbox' })).toBeTruthy();
    await addCard('駅');
    expect(listCards(db, null).map((c) => c.term)).toEqual(['駅']);
  });
});

/** Deletes a folder behind the app's back (as another screen would). */
function deleteFolderElsewhere(id: string) {
  deleteFolder(db, id);
}
