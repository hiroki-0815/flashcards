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

import { listCards } from './cardService';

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
