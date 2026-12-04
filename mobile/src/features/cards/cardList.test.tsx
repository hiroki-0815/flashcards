// Requirements: Task 2.3 (Inbox list with live updates) and the Inbox decision in
// docs/product.md (unsorted cards, newest first). Real SQLite database; only the native
// change notification (which can't run in Node) is simulated.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Db } from '@/db/types';
import { createTestDrizzle } from '@/db/testDb';
import '@/lib/i18n';

import { createCard, deleteCard, listCards } from './cardService';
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

describe('reordering cards (3.7)', () => {
  const drop = (
    jest.requireMock('react-native-reorderable-list') as {
      __simulateDrop: (d: { from: number; to: number }) => void;
    }
  ).__simulateDrop;
  // In the Inbox the list is: the section (count, Select, Study) at 0, then the cards from 1.
  const CARD = 1;

  function addThree() {
    createCard(db, { term: 'A' }, T0);
    createCard(db, { term: 'B' }, minutesLater(1));
    createCard(db, { term: 'C' }, minutesLater(2));
  }
  const savedOrder = () => listCards(db, null).map((c) => c.term);
  const rowOf = (term: string) =>
    screen
      .getAllByTestId('card-row')
      .find((r) => within(r).getByTestId('card-term').props.children === term)!;

  test('cards get a ≡ drag handle once there are two', async () => {
    createCard(db, { term: 'A' }, T0);
    await renderInbox();
    expect(screen.queryByTestId('drag-handle')).toBeNull();
    createCard(db, { term: 'B' }, minutesLater(1));
    await databaseChanged('cards');
    expect(screen.getAllByTestId('drag-handle')).toHaveLength(2);
  });

  test('dragging a card saves its new place, and the list shows it', async () => {
    addThree(); // C, B, A
    await renderInbox();
    await act(async () => drop({ from: CARD + 0, to: CARD + 2 }));
    expect(savedOrder()).toEqual(['B', 'A', 'C']);
    await databaseChanged('cards');
    expect(shownTerms()).toEqual(['B', 'A', 'C']);
  });

  test('a card dropped above the section becomes the first card', async () => {
    addThree(); // C, B, A
    await renderInbox();
    await act(async () => drop({ from: CARD + 2, to: 0 }));
    expect(savedOrder()).toEqual(['A', 'C', 'B']);
  });

  test('dropping a card where it started saves nothing', async () => {
    addThree();
    await renderInbox();
    await act(async () => drop({ from: CARD + 1, to: CARD + 1 }));
    const positions = sqlite.prepare('SELECT position FROM cards').all() as { position: number }[];
    expect(positions.map((p) => p.position).sort()).toEqual(
      listCards(db, null)
        .map((c) => c.position)
        .sort(),
    );
    expect(savedOrder()).toEqual(['C', 'B', 'A']);
  });

  /** The Inbox as in the app: inside the safe-area provider the selection bar needs. */
  async function renderInboxInApp() {
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <CardList folderId={null} />
      </SafeAreaProvider>,
    );
    await act(async () => {});
  }

  test('while choosing cards there are no handles (rows are checkboxes)', async () => {
    addThree();
    await renderInboxInApp();
    await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
    expect(screen.queryByTestId('drag-handle')).toBeNull();
    expect(rowOf('A').props.accessibilityActions).toBeUndefined();
  });

  test('long-pressing a card (not its handle) still starts choosing cards', async () => {
    addThree();
    await renderInboxInApp();
    await fireEvent(rowOf('B'), 'longPress');
    expect(screen.getByText('1 selected')).toBeTruthy();
  });

  test('VoiceOver: the first card can only move down, the last only up', async () => {
    addThree(); // C, B, A
    await renderInbox();
    const names = (term: string) =>
      (rowOf(term).props.accessibilityActions as { name: string }[]).map((a) => a.name);
    expect(names('C')).toEqual(['moveDown']);
    expect(names('B')).toEqual(['moveUp', 'moveDown']);
    expect(names('A')).toEqual(['moveUp']);
  });

  test('VoiceOver: Move up / Move down saves the new place', async () => {
    addThree(); // C, B, A
    await renderInbox();
    await fireEvent(rowOf('C'), 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } });
    expect(savedOrder()).toEqual(['B', 'C', 'A']);
    await databaseChanged('cards');
    await fireEvent(rowOf('A'), 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } });
    expect(savedOrder()).toEqual(['B', 'A', 'C']);
  });

  test('with rows above the cards (subfolders), a card drop still lands in the right place', async () => {
    addThree(); // C, B, A
    const leading = ['X', 'Y'].map((name) => ({ key: name, render: () => <Text>{name}</Text> }));
    const folderMoves: [number, number][] = [];
    await render(
      <CardList
        folderId={null}
        leading={leading}
        onMoveLeading={(f, t) => folderMoves.push([f, t])}
      />,
    );
    await act(async () => {});
    // X, Y, section, then cards from 3.
    await act(async () => drop({ from: 3, to: 5 }));
    expect(savedOrder()).toEqual(['B', 'A', 'C']);
    // A card dropped up among the folders becomes the first card; the folders don't move.
    await databaseChanged('cards');
    await act(async () => drop({ from: 5, to: 0 }));
    expect(savedOrder()).toEqual(['C', 'B', 'A']);
    expect(folderMoves).toEqual([]);
  });
});
