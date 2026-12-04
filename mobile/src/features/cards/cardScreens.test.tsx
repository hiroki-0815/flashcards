// End to end for Task 2.4 (open, edit, delete a card; never lose input or progress by accident).
// Real screens, router and SQLite database. Simulated only: the native iOS alert and
// expo-sqlite's change notification, which can't run in Node.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import CardDetailScreen from '@/app/card/[id]/index';
import EditCardScreen from '@/app/card/[id]/edit';
import NewCardScreen from '@/app/card/new';
import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import '@/lib/i18n';

import { createCard, getCard, listCards } from './cardService';
import { CardList } from './components/CardList';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
}));

type ChangeListener = (event: { tableName: string }) => void;
const mockChangeListeners = new Set<ChangeListener>();
jest.mock('expo-sqlite', () => ({
  addDatabaseChangeListener: (listener: ChangeListener) => {
    mockChangeListeners.add(listener);
    return { remove: () => mockChangeListeners.delete(listener) };
  },
}));

let db: Db;
let sqlite: DatabaseSync;
let alertSpy: jest.SpyInstance;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
  mockChangeListeners.clear();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

/** What expo-sqlite does on the phone after a write. */
async function databaseChanged() {
  await act(async () =>
    mockChangeListeners.forEach((listener) => listener({ tableName: 'cards' })),
  );
}

async function renderApp(initialUrl = '/') {
  await renderRouter(
    {
      _layout: () => <Stack />,
      index: () => <CardList folderId={null} />,
      'card/new': NewCardScreen,
      'card/[id]/index': CardDetailScreen,
      'card/[id]/edit': EditCardScreen,
    },
    { initialUrl },
  );
  await act(async () => {}); // let live queries load
}

/** Taps a button in the last shown alert, as the user would. */
async function chooseInAlert(buttonText: string) {
  const buttons = alertSpy.mock.lastCall?.[2] as AlertButton[];
  const button = buttons.find((b) => b.text === buttonText);
  if (!button) throw new Error(`No "${buttonText}" button in alert`);
  await act(async () => button.onPress?.());
}

const progressOf = (cardId: string) =>
  sqlite.prepare('SELECT * FROM review_states WHERE card_id = ?').get(cardId);

describe('card detail', () => {
  test('tapping a card in the Inbox opens it with all its content', async () => {
    const card = createCard(db, {
      term: '改札',
      reading: 'かいさつ',
      meaning: 'ticket gate',
      examples: [{ sentence: '改札で待ってて。', translation: 'Wait at the gate.' }],
      notes: 'Shinjuku station',
    });
    await renderApp();
    await fireEvent.press(screen.getByText('改札'));
    await act(async () => {});

    expect(screen).toHavePathname(`/card/${card.id}`);
    for (const text of [
      'かいさつ',
      'ticket gate',
      '改札で待ってて。',
      'Wait at the gate.',
      'Shinjuku station',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  test('a Japanese card shows romaji for its reading, nuance too', async () => {
    const card = createCard(db, { term: '改札', reading: 'かいさつ', nuance: 'At stations', language: 'ja' });
    await renderApp(`/card/${card.id}`);
    expect(screen.getByTestId('romaji')).toHaveTextContent('kaisatsu');
    expect(screen.getByText('At stations')).toBeOnTheScreen();
  });

  test('example sentences with a kana reading show their romaji too', async () => {
    const card = createCard(db, {
      term: '改札',
      reading: 'かいさつ',
      language: 'ja',
      examples: [{ sentence: '改札で待つ。', translation: 'Wait.', reading: 'かいさつでまつ。' }],
    });
    await renderApp(`/card/${card.id}`);
    const guides = screen.getAllByTestId('romaji');
    expect(guides[1]).toHaveTextContent('Kaisatsudematsu.');
  });

  test('a kana-only Japanese card shows them for the word itself', async () => {
    const card = createCard(db, { term: 'カメラ', language: 'ja' });
    await renderApp(`/card/${card.id}`);
    expect(screen.getByTestId('romaji')).toHaveTextContent('kamera');
  });

  test('a kanji card without a reading, and an English card, show no romaji', async () => {
    const noReading = createCard(db, { term: '改札', language: 'ja' });
    await renderApp(`/card/${noReading.id}`);
    expect(screen.queryByTestId('romaji')).toBeNull();

    const english = createCard(db, { term: 'take off', language: 'en' });
    await renderApp(`/card/${english.id}`);
    expect(screen.queryByTestId('romaji')).toBeNull();
  });

  test('a card that no longer exists shows a message instead of an empty screen', async () => {
    await renderApp('/card/missing-id');
    expect(screen.getByText('This card no longer exists.')).toBeTruthy();
  });
});

describe('editing', () => {
  test('editing a card does not warn that the card itself is a duplicate', async () => {
    const card = createCard(db, { term: '改札', language: 'ja' });
    await renderApp(`/card/${card.id}/edit`);
    expect(screen.queryByTestId('duplicate-warning')).toBeNull();
  });

  test('editing still warns about another card with the same word', async () => {
    const card = createCard(db, { term: '改札', language: 'ja' });
    createCard(db, { term: 'かいさつ', language: 'ja' });
    await renderApp(`/card/${card.id}/edit`);
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. かいさつ'), 'かいさつ');
    expect(screen.getByText('かいさつ is already in Inbox')).toBeOnTheScreen();
  });

  test('the edit form starts with the card content, and saving updates the card and closes', async () => {
    const card = createCard(db, { term: '改札', meaning: 'gate' });
    await renderApp(`/card/${card.id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    await act(async () => {});

    expect(screen.getByDisplayValue('改札')).toBeTruthy();
    await fireEvent.changeText(screen.getByDisplayValue('gate'), 'ticket gate');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await databaseChanged();

    expect(getCard(db, card.id)?.meaning).toBe('ticket gate');
    expect(screen).toHavePathname(`/card/${card.id}`);
    expect(screen.getByText('ticket gate')).toBeTruthy();
  });

  test('editing keeps learning progress, folder and fields the form does not show', async () => {
    sqlite
      .prepare('INSERT INTO folders (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run('station', 'Station', 0, 0);
    const card = createCard(db, { term: '改札', nuance: 'Used in stations', folderId: 'station' });
    sqlite
      .prepare('UPDATE review_states SET reps = 7, lapses = 1, state = 2 WHERE card_id = ?')
      .run(card.id);
    const progressBefore = progressOf(card.id);

    await renderApp(`/card/${card.id}/edit`);
    await fireEvent.changeText(screen.getByDisplayValue('改札'), '改札口');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(getCard(db, card.id)).toMatchObject({
      term: '改札口',
      nuance: 'Used in stations',
      folderId: 'station',
    });
    expect(progressOf(card.id)).toEqual(progressBefore);
    // Opened directly (nothing to go back to): saving lands on the card instead of staying put.
    expect(screen).toHavePathname(`/card/${card.id}`);
  });

  test('clearing the word is not allowed (Save is disabled)', async () => {
    const card = createCard(db, { term: '改札' });
    await renderApp(`/card/${card.id}/edit`);
    await fireEvent.changeText(screen.getByDisplayValue('改札'), '　');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('deleting', () => {
  test('deleting asks first; confirming removes the card from the Inbox', async () => {
    const keep = createCard(db, { term: '駅' });
    const card = createCard(db, { term: '改札' });
    await renderApp(`/card/${card.id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete card' }));

    expect(alertSpy).toHaveBeenCalledWith('Delete “改札”?', expect.any(String), expect.any(Array));
    expect(getCard(db, card.id)).not.toBeNull(); // nothing happens before confirming

    await chooseInAlert('Delete');
    expect(getCard(db, card.id)).toBeNull();
    expect(screen).not.toHavePathname(`/card/${card.id}`);
    expect(listCards(db, null).map((c) => c.id)).toEqual([keep.id]);
  });

  test('cancelling the confirmation keeps the card', async () => {
    const card = createCard(db, { term: '改札' });
    await renderApp(`/card/${card.id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete card' }));
    await chooseInAlert('Cancel');
    expect(getCard(db, card.id)).not.toBeNull();
    expect(screen).toHavePathname(`/card/${card.id}`);
  });
});

describe('closing a form with unsaved input', () => {
  async function openNewCardForm() {
    await renderApp('/');
    await testRouter.push('/card/new');
  }

  test('closing without changes closes immediately, without asking', async () => {
    await openNewCardForm();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(alertSpy).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/');
  });

  test('closing with typed input asks; "Keep editing" keeps the input', async () => {
    await openNewCardForm();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(alertSpy).toHaveBeenCalledWith(
      'Discard changes?',
      expect.any(String),
      expect.any(Array),
    );

    await chooseInAlert('Keep editing');
    expect(screen).toHavePathname('/card/new');
    expect(screen.getByDisplayValue('改札')).toBeTruthy();
  });

  test('"Discard" closes the form and saves nothing', async () => {
    await openNewCardForm();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 改札'), '改札');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await chooseInAlert('Discard');
    expect(screen).toHavePathname('/');
    expect(listCards(db, null)).toEqual([]);
  });

  test('an edit form asks before discarding changes too', async () => {
    const card = createCard(db, { term: '改札' });
    await renderApp(`/card/${card.id}/edit`);
    await fireEvent.changeText(screen.getByDisplayValue('改札'), '改札口');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(alertSpy).toHaveBeenCalledWith(
      'Discard changes?',
      expect.any(String),
      expect.any(Array),
    );
    expect(getCard(db, card.id)?.term).toBe('改札');
  });
});
