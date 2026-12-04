// End to end for Task 2.2: the real New card screen saves to the Inbox and closes.
// Only the native database client is replaced, by a real SQLite database running in Node.
import { fireEvent } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import NewCardScreen from '@/app/card/new';
import '@/lib/i18n';

import { getToastMessage } from '@/lib/toast';

import { createCard, listCards } from './cardService';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);

beforeEach(async () => {
  mockDb.current = (await createTestDrizzle()).db;
});

async function openNewCard() {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <Text>home</Text>,
      'card/new': NewCardScreen,
    },
    { initialUrl: '/' },
  );
  await testRouter.push('/card/new');
}

const saveButton = () => screen.getByRole('button', { name: 'Save' });

test('Save is disabled until a word is entered', async () => {
  await openNewCard();
  expect(saveButton()).toBeDisabled();
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
  expect(saveButton()).toBeEnabled();
});

test('saving puts the card in the Inbox and closes the screen', async () => {
  await openNewCard();
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. ticket gate'), 'ticket gate');
  await fireEvent.press(saveButton());

  expect(listCards(mockDb.current!, null)).toEqual([
    expect.objectContaining({ term: '改札', meaning: 'ticket gate', folderId: null }),
  ]);
  expect(screen).toHavePathname('/');
  expect(getToastMessage()).toBe('Saved “改札” to Inbox');
});

test('an invalid example shows a translated message and the screen stays open', async () => {
  await openNewCard();
  await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
  await fireEvent.changeText(
    screen.getByPlaceholderText('e.g. Wait for me at the ticket gate.'),
    'Wait for me.',
  );
  await fireEvent.press(saveButton());

  expect(screen.getByText('Each example needs a sentence, not only a translation.')).toBeTruthy();
  expect(screen).toHavePathname('/card/new');
  expect(listCards(mockDb.current!, null)).toEqual([]);
});

describe('duplicate warning (5.3)', () => {
  const typeWord = (text: string) =>
    fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), text);

  test('typing a word already saved says where it is, and it can still be saved', async () => {
    createCard(mockDb.current!, { term: '改札', reading: 'かいさつ', language: 'ja' });
    await openNewCard();
    expect(screen.queryByTestId('duplicate-warning')).toBeNull();
    await typeWord('改札');
    expect(screen.getByText('改札（かいさつ） is already in Inbox')).toBeOnTheScreen();
    await fireEvent.press(saveButton());
    expect(listCards(mockDb.current!, null)).toHaveLength(2);
  });

  test('the warning goes away when the word changes', async () => {
    createCard(mockDb.current!, { term: '改札', language: 'ja' });
    await openNewCard();
    await typeWord('改札');
    expect(screen.getByTestId('duplicate-warning')).toBeOnTheScreen();
    await typeWord('改札口');
    expect(screen.queryByTestId('duplicate-warning')).toBeNull();
  });

  test('many matches show three and how many more', async () => {
    for (let i = 0; i < 5; i++) createCard(mockDb.current!, { term: 'カメラ', language: 'ja' });
    await openNewCard();
    await typeWord('かめら');
    expect(screen.getAllByText('カメラ is already in Inbox')).toHaveLength(3);
    expect(screen.getByText('and 2 more')).toBeOnTheScreen();
  });
});
