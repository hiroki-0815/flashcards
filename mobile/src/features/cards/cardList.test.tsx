// Requirements: Task 2.3 (Inbox list with live updates) and the Inbox decision in
// docs/product.md (unsorted cards, newest first). Real SQLite database; only the native
// change notification (which can't run in Node) is simulated.
import type { DatabaseSync } from 'node:sqlite';

import { act, render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import '@/lib/i18n';

import { createCard, deleteCard } from './cardService';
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

/** What expo-sqlite does on the phone after a write to `tableName`. */
async function databaseChanged(tableName: string) {
  await act(async () => {
    mockChangeListeners.forEach((listener) => listener({ tableName }));
  });
}

let db: Db;
let sqlite: DatabaseSync;
const T0 = new Date(Date.UTC(2026, 11, 3, 8, 0));
const minutesLater = (n: number) => new Date(T0.getTime() + n * 60_000);

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
  mockChangeListeners.clear();
});

async function renderInbox() {
  await render(<CardList folderId={null} />);
  await act(async () => {}); // let the first query resolve
}

const shownTerms = () => screen.queryAllByTestId('card-term').map((node) => node.props.children);

test('an empty Inbox explains what it is for and offers a button to add a card', async () => {
  await renderInbox();
  expect(screen.getByText('No cards yet')).toBeTruthy();
  expect(screen.getByText('Cards you add without choosing a folder land here.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add card' })).toBeTruthy();
});

test('cards are listed newest first', async () => {
  createCard(db, { term: '駅' }, T0);
  createCard(db, { term: '改札' }, minutesLater(1));
  createCard(db, { term: '終点' }, minutesLater(2));
  await renderInbox();
  expect(shownTerms()).toEqual(['終点', '改札', '駅']);
  expect(screen.getByText('3 cards')).toBeTruthy();
});

test('a row shows the word, its reading and its meaning', async () => {
  createCard(db, { term: '改札', reading: 'かいさつ', meaning: 'ticket gate' }, T0);
  await renderInbox();
  const row = within(screen.getByTestId('card-row'));
  expect(row.getByText('改札')).toBeTruthy();
  expect(row.getByText('かいさつ')).toBeTruthy();
  expect(row.getByText('ticket gate')).toBeTruthy();
});

test('cards in a folder and deleted cards are not in the Inbox', async () => {
  sqlite
    .prepare('INSERT INTO folders (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run('station', 'Station', 0, 0);
  createCard(db, { term: '駅' }, T0);
  createCard(db, { term: '改札', folderId: 'station' }, T0);
  deleteCard(db, createCard(db, { term: '終点' }, T0).id, minutesLater(1));
  await renderInbox();
  expect(shownTerms()).toEqual(['駅']);
  expect(screen.getByText('1 card')).toBeTruthy();
});

test('a newly saved card appears at the top without reopening the screen', async () => {
  createCard(db, { term: '駅' }, T0);
  await renderInbox();
  createCard(db, { term: '改札' }, minutesLater(1));
  await databaseChanged('cards');
  expect(shownTerms()).toEqual(['改札', '駅']);
});

test('a deleted card disappears without reopening the screen', async () => {
  const card = createCard(db, { term: '駅' }, T0);
  await renderInbox();
  deleteCard(db, card.id, minutesLater(1));
  await databaseChanged('cards');
  expect(shownTerms()).toEqual([]);
  expect(screen.getByText('No cards yet')).toBeTruthy();
});

describe('rows above the cards that can be dragged (used for subfolders)', () => {
  // The drag list is mocked in jest.setup.ts; this drops an item as a finished drag reports it.
  const drop = (
    jest.requireMock('react-native-reorderable-list') as {
      __simulateDrop: (d: { from: number; to: number }) => void;
    }
  ).__simulateDrop;

  /** Renders a list with three leading rows and two cards; returns the moves it reported. */
  async function renderWithLeading() {
    createCard(db, { term: '改札' }, T0);
    createCard(db, { term: '切符' }, minutesLater(1));
    const moves: [number, number][] = [];
    const leading = ['A', 'B', 'C'].map((name) => ({
      key: name,
      render: () => <Text>{name}</Text>,
    }));
    await render(
      <CardList
        folderId={null}
        leading={leading}
        onMoveLeading={(from, to) => moves.push([from, to])}
      />,
    );
    return moves;
  }

  test('a leading row dropped among the cards is reported at the last leading place', async () => {
    const moves = await renderWithLeading();
    await act(async () => drop({ from: 0, to: 4 })); // past the section and a card
    expect(moves).toEqual([[0, 2]]);
  });

  test('drops that start on a card or the section are not reported', async () => {
    const moves = await renderWithLeading();
    await act(async () => drop({ from: 3, to: 0 })); // the section
    await act(async () => drop({ from: 4, to: 1 })); // a card
    expect(moves).toEqual([]);
  });

  test('leading rows show before the cards, and the list is not "empty" without cards', async () => {
    await render(
      <CardList folderId={null} leading={[{ key: 'A', render: () => <Text>A</Text> }]} />,
    );
    expect(screen.getByText('A')).toBeOnTheScreen();
    expect(screen.queryByText('No cards yet')).toBeNull();
  });
});
