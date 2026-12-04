// Task 2B.4: the card form and the library follow the learning language.
// Real screens, router and SQLite database.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import EditCardScreen from '@/app/card/[id]/edit';
import NewCardScreen from '@/app/card/new';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { LibraryList } from '@/features/library/components/LibraryList';
import { createFolder } from '@/features/library/folderService';
import { setLearningLanguage } from '@/features/settings/settingsService';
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

beforeEach(async () => {
  db = (await createTestDrizzle()).db;
  mockDb.current = db;
});

async function openNewCard() {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <Text>home</Text>,
      'card/new': NewCardScreen,
      'card/[id]/edit': EditCardScreen,
    },
    { initialUrl: '/' },
  );
  await testRouter.push('/card/new');
}

const readingField = () => screen.queryByPlaceholderText('e.g. かいさつ');
const addReading = () => screen.queryByRole('button', { name: 'Add reading' });
const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save' }));

describe('learning Japanese', () => {
  beforeEach(() => setLearningLanguage(db, 'ja'));

  test('before a word is typed, Reading waits behind "Add reading"', async () => {
    await openNewCard();
    expect(readingField()).toBeNull();
    expect(addReading()).toBeOnTheScreen();
  });

  test('a word with kanji opens the Reading field', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    expect(readingField()).toBeOnTheScreen();
    expect(addReading()).toBeNull();
  });

  test('the form shows romaji as the reading is typed', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    expect(screen.queryByTestId('romaji')).toBeNull();
    await fireEvent.changeText(readingField()!, 'かいさつ');
    expect(screen.getByTestId('romaji')).toHaveTextContent('kaisatsu');
  });

  test('a kana-only word keeps Reading folded, and it can still be added', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), 'カメラ');
    expect(readingField()).toBeNull();
    await fireEvent.press(addReading()!);
    expect(readingField()).toBeOnTheScreen();
  });

  test('a typed reading never disappears, even if the word changes to kana', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    await fireEvent.changeText(readingField()!, 'かいさつ');
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), 'かいさつ');
    expect(readingField()).toHaveDisplayValue('かいさつ');
  });

  test('a new card is saved as Japanese with its reading', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    await fireEvent.changeText(readingField()!, 'かいさつ');
    await save();
    expect(listCards(db, null, 'ja')).toEqual([
      expect.objectContaining({ term: '改札', reading: 'かいさつ', language: 'ja' }),
    ]);
    expect(listCards(db, null, 'en')).toEqual([]);
  });
});

describe('learning English', () => {
  beforeEach(() => setLearningLanguage(db, 'en'));

  test('no romaji in the form', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. ticket gate'), 'take off');
    expect(screen.queryByTestId('romaji')).toBeNull();
  });

  test('the form has English examples and no Reading at all', async () => {
    await openNewCard();
    expect(screen.getByPlaceholderText('e.g. ticket gate')).toBeOnTheScreen(); // the word
    expect(screen.getByPlaceholderText('e.g. 改札')).toBeOnTheScreen(); // its meaning
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. ticket gate'), '改札');
    expect(readingField()).toBeNull();
    expect(addReading()).toBeNull();
  });

  test('a new card is saved as English, in the English Inbox', async () => {
    await openNewCard();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. ticket gate'), 'ticket gate');
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    await fireEvent.press(screen.getByRole('button', { name: 'Add example' }));
    await fireEvent.changeText(
      screen.getByLabelText('Example 1, English'),
      'Meet me at the ticket gate.',
    );
    await save();
    expect(listCards(db, null, 'en')).toEqual([
      expect.objectContaining({
        term: 'ticket gate',
        meaning: '改札',
        language: 'en',
        examples: [{ sentence: 'Meet me at the ticket gate.', translation: '' }],
      }),
    ]);
    expect(listCards(db, null, 'ja')).toEqual([]);
  });

  test('editing a Japanese card follows the card, not the setting (Reading kept)', async () => {
    const card = createCard(db, { term: '改札', reading: 'かいさつ' });
    await openNewCard();
    await testRouter.push(`/card/${card.id}/edit`);
    expect(readingField()).toHaveDisplayValue('かいさつ');
    await fireEvent.changeText(readingField()!, 'かいさつぐち');
    await save();
    expect(getCard(db, card.id)).toMatchObject({ reading: 'かいさつぐち', language: 'ja' });
  });
});

describe('switching the learning language switches the library', () => {
  const rows = () =>
    screen
      .getAllByTestId('library-row')
      .map((row) => [
        within(row).getByTestId('library-row-name').props.children,
        within(row).getByTestId('library-row-count').props.children,
      ]);

  test('each language shows only its own Inbox and folders; switching back is unchanged', async () => {
    const station = createFolder(db, '駅', undefined, 'ja');
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: 'カメラ' });
    createFolder(db, 'Travel', undefined, 'en');
    createCard(db, { term: 'ticket gate', language: 'en' });
    setLearningLanguage(db, 'ja');

    await renderRouter({ _layout: () => <Stack />, index: LibraryList }, { initialUrl: '/' });
    await act(async () => {});
    const japanese = [
      ['Inbox', 1],
      ['駅', 1],
    ];
    expect(rows()).toEqual(japanese);

    setLearningLanguage(db, 'en');
    await databaseChanged('app_settings');
    expect(rows()).toEqual([
      ['Inbox', 1],
      ['Travel', 0],
    ]);

    setLearningLanguage(db, 'ja');
    await databaseChanged('app_settings');
    expect(rows()).toEqual(japanese);
  });
});
