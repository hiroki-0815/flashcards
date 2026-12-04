// End to end for Task 3.1: Library with the Inbox first, creating, renaming and deleting
// folders. Real screens, router and SQLite database. Simulated only: the native iOS alert and
// expo-sqlite's change notification.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';
import * as reorderable from 'react-native-reorderable-list';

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

import { createFolder, deleteFolder, getFolder, getFolderTree } from './folderService';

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
// The drag list is mocked in jest.setup.ts; this drops an item as a finished drag reports it.
const drop = (
  reorderable as unknown as { __simulateDrop: (d: { from: number; to: number }) => void }
).__simulateDrop;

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
    expect(getFolderTree(db, 'en').map((f) => f.name)).toEqual(['Travel']);
    expect(getFolderTree(db, 'ja')).toEqual([]);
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
      '2 cards will move to the Inbox, with their progress.',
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
      'There are no cards in it.',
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

describe('nested folders (3.2)', () => {
  const sub = (name: string, parentId: string) =>
    createFolder(db, name, new Date(), 'ja', parentId);
  // Earlier screens stay mounted under the top one: press the newest row with this name.
  const open = async (name: string) => {
    const rows = screen
      .getAllByTestId('library-row')
      .filter((row) => within(row).getByTestId('library-row-name').props.children === name);
    await fireEvent.press(rows[rows.length - 1]);
    await act(async () => {});
  };
  const pathText = () =>
    within(screen.getByTestId('breadcrumbs'))
      .getAllByText(/./)
      .map((t) => t.props.children)
      .filter((t) => t !== '›');

  test('the Library lists only top-level folders, counting cards in their subfolders', async () => {
    const station = createFolder(db, '駅');
    const transfer = sub('乗り換え', station.id);
    createCard(db, { term: '駅', folderId: station.id });
    createCard(db, { term: '乗り換え', folderId: transfer.id });
    await renderLibrary();
    expect(libraryRows()).toEqual([
      ['Inbox', 0],
      ['駅', 2],
    ]);
  });

  test('a folder shows its subfolders above its own cards, and opens them', async () => {
    const station = createFolder(db, '駅');
    const transfer = sub('乗り換え', station.id);
    createCard(db, { term: '駅前', folderId: station.id });
    createCard(db, { term: '乗車', folderId: transfer.id });
    await renderLibrary();
    await open('駅');
    expect(screen.getByText('乗り換え')).toBeOnTheScreen(); // only shown inside 駅
    expect(screen.getByText('駅前')).toBeOnTheScreen();
    expect(screen.queryByText('乗車')).toBeNull(); // a subfolder's cards stay in it
    expect(screen.getByText('2 cards')).toBeOnTheScreen(); // Study covers the subfolder too
    await open('乗り換え');
    expect(screen).toHavePathname(`/folder/${transfer.id}`);
    expect(screen.getByText('乗車')).toBeOnTheScreen();
  });

  test('every folder screen shows a visible button to make a folder inside it', async () => {
    const station = createFolder(db, '駅');
    await renderLibrary();
    await open('駅');
    await fireEvent.press(screen.getByRole('button', { name: 'New folder in “駅”' }));
    await act(async () => {});
    expect(screen).toHavePathname('/folder/new');
    expect(screen).toHaveSearchParams({ parentId: station.id });
  });

  test('the 5th level has no way to add a folder inside; the 4th still does', async () => {
    let parent = createFolder(db, 'L1');
    for (let level = 2; level <= 5; level++) parent = sub(`L${level}`, parent.id);
    await renderLibrary();
    for (let level = 1; level <= 4; level++) await open(`L${level}`);
    expect(screen.getByRole('button', { name: 'New folder in “L4”' })).toBeOnTheScreen();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Folder actions' }).at(-1)!);
    expect((alertSpy.mock.lastCall?.[2] as AlertButton[]).map((b) => b.text)).toContain(
      'New folder inside',
    );
    await open('L5');
    expect(screen.queryByRole('button', { name: 'New folder in “L5”' })).toBeNull();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Folder actions' }).at(-1)!);
    expect((alertSpy.mock.lastCall?.[2] as AlertButton[]).map((b) => b.text)).toEqual([
      'Rename',
      'Delete folder',
      'Cancel',
    ]);
  });

  test('a folder with only subfolders is not shown as empty', async () => {
    const station = createFolder(db, '駅');
    sub('乗り換え', station.id);
    await renderLibrary();
    await open('駅');
    expect(screen.queryByText('No cards in this folder yet')).toBeNull();
    expect(screen.getByText('乗り換え')).toBeOnTheScreen();
  });

  test('a nested folder shows its path; a top-level folder does not need one', async () => {
    const station = createFolder(db, '駅');
    const transfer = sub('乗り換え', station.id);
    sub('新幹線', transfer.id);
    await renderLibrary();
    await open('駅');
    expect(screen.queryByTestId('breadcrumbs')).toBeNull();
    await open('乗り換え');
    await open('新幹線');
    expect(pathText()).toEqual(['Library', '駅', '乗り換え', '新幹線']);
  });

  test('tapping a folder in the path goes straight back to it', async () => {
    const station = createFolder(db, '駅');
    const transfer = sub('乗り換え', station.id);
    sub('新幹線', transfer.id);
    await renderLibrary();
    await open('駅');
    await open('乗り換え');
    await open('新幹線');
    await fireEvent.press(within(screen.getByTestId('breadcrumbs')).getByText('駅'));
    await act(async () => {});
    expect(screen).toHavePathname(`/folder/${station.id}`);
    await open('乗り換え');
    await fireEvent.press(within(screen.getByTestId('breadcrumbs')).getByText('Library'));
    await act(async () => {});
    expect(screen).toHavePathname('/library');
  });

  test('"New folder inside" creates the folder in this folder', async () => {
    const station = createFolder(db, '駅');
    await renderLibrary();
    await open('駅');
    await fireEvent.press(screen.getByRole('button', { name: 'Folder actions' }));
    await chooseInAlert('New folder inside');
    await act(async () => {});
    expect(screen).toHavePathname('/folder/new');
    expect(screen).toHaveSearchParams({ parentId: station.id });
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 駅'), '乗り換え');
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    await databaseChanged('folders'); // the app's database tells open screens it changed
    const [root] = getFolderTree(db, 'ja');
    expect(root.children.map((f) => f.name)).toEqual(['乗り換え']);
    expect(screen).toHavePathname(`/folder/${station.id}`);
    expect(screen.getByText('乗り換え')).toBeOnTheScreen(); // only shown inside 駅
  });

  test('deleting a folder with subfolders says they go too, and how many cards move', async () => {
    const station = createFolder(db, '駅');
    const transfer = sub('乗り換え', station.id);
    createCard(db, { term: '乗車', folderId: transfer.id });
    await renderLibrary();
    await open('駅');
    await fireEvent.press(screen.getByRole('button', { name: 'Folder actions' }));
    await chooseInAlert('Delete folder');
    expect(alertSpy).toHaveBeenLastCalledWith(
      'Delete “駅”?',
      'Its 1 subfolder will be deleted too.\n1 card will move to the Inbox, with its progress.',
      expect.any(Array),
    );
  });
});

describe('reordering folders (3.6)', () => {
  test('folder rows get a ≡ drag handle once there are two folders (the Inbox never does)', async () => {
    createFolder(db, 'A');
    await renderLibrary();
    expect(screen.queryByTestId('drag-handle')).toBeNull();
    createFolder(db, 'B');
    await databaseChanged('folders');
    expect(screen.getAllByTestId('drag-handle')).toHaveLength(2);
  });

  test('dragging a folder in the Library saves its new place', async () => {
    ['A', 'B', 'C'].forEach((n) => createFolder(db, n));
    await renderLibrary();
    await act(async () => drop({ from: 0, to: 2 }));
    await databaseChanged('folders');
    expect(libraryRows().map(([name]) => name)).toEqual(['Inbox', 'B', 'C', 'A']);
  });

  test('VoiceOver can move a folder with Move up / Move down', async () => {
    ['A', 'B'].forEach((n) => createFolder(db, n));
    await renderLibrary();
    const rowB = screen
      .getAllByTestId('library-row')
      .find((r) => within(r).getByTestId('library-row-name').props.children === 'B')!;
    expect(rowB.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
      'moveUp',
    ]);
    await fireEvent(rowB, 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } });
    await databaseChanged('folders');
    expect(libraryRows().map(([name]) => name)).toEqual(['Inbox', 'B', 'A']);
  });

  test('long-pressing a folder row (not its handle) still opens its menu', async () => {
    ['A', 'B'].forEach((n) => createFolder(db, n));
    await renderLibrary();
    await fireEvent(screen.getByText('A'), 'longPress');
    expect(alertSpy).toHaveBeenLastCalledWith('A', undefined, expect.any(Array));
  });

  test('the Library shows folders in the saved order, the Inbox always first', async () => {
    const [a] = ['A', 'B'].map((n) => createFolder(db, n));
    const { moveFolderTo } = jest.requireActual('./folderService');
    moveFolderTo(db, a.id, 1);
    await renderLibrary();
    expect(libraryRows().map(([name]) => name)).toEqual(['Inbox', 'B', 'A']);
  });
});
