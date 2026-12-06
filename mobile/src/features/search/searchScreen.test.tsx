// Task 5.1: the Search tab. Real screens, router and SQLite database.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import SearchTab from '@/app/(tabs)/search';
import CardDetailRoute from '@/app/card/[id]/index';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { createCard } from '@/features/cards/cardService';
import { createFolder } from '@/features/library/folderService';
import { setLearningLanguage } from '@/features/settings/settingsService';
import { gradeCard } from '@/features/study/reviewService';
import '@/lib/i18n';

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
  setLearningLanguage(db, 'ja');
});

async function openSearch() {
  await renderRouter(
    { _layout: () => <Stack />, index: SearchTab, 'card/[id]/index': CardDetailRoute },
    { initialUrl: '/' },
  );
  await act(async () => {});
}

const type = async (text: string) => {
  await fireEvent.changeText(screen.getByLabelText('Search your words'), text);
  await act(async () => {});
};
const resultTerms = () => screen.queryAllByTestId('card-term').map((t) => t.props.children);

test('before typing, it explains what can be searched', async () => {
  createCard(db, { term: '改札' });
  await openSearch();
  expect(screen.getByText(/Search all your words/)).toBeOnTheScreen();
  expect(resultTerms()).toEqual([]);
});

test('results appear while typing, with their folder and a count', async () => {
  const station = createFolder(db, '駅');
  createCard(db, {
    term: '改札',
    reading: 'かいさつ',
    meaning: 'ticket gate',
    folderId: station.id,
  });
  createCard(db, { term: 'カメラ', meaning: 'camera' });
  await openSearch();
  await type('カイ');
  expect(resultTerms()).toEqual(['改札']);
  expect(screen.getByTestId('card-place')).toHaveTextContent('駅');
  expect(screen.getByText('1 word')).toBeOnTheScreen();
  await type('ca');
  expect(resultTerms()).toEqual(['カメラ']);
  expect(screen.getByTestId('card-place')).toHaveTextContent('Inbox');
});

test('no match says so', async () => {
  createCard(db, { term: '改札' });
  await openSearch();
  await type('電車');
  expect(screen.getByText('No words match “電車”.')).toBeOnTheScreen();
});

test('tapping a result opens the card', async () => {
  createCard(db, { term: '改札', meaning: 'ticket gate' });
  await openSearch();
  await type('gate');
  await fireEvent.press(screen.getByTestId('card-row'));
  await act(async () => {});
  expect(screen).toHavePathname(expect.stringMatching(/^\/card\//));
  expect(screen.getByText('ticket gate')).toBeOnTheScreen();
});

test('results update when a card is added while searching', async () => {
  createCard(db, { term: '改札' });
  await openSearch();
  await type('改札');
  createCard(db, { term: '改札口' });
  await databaseChanged('cards');
  expect(resultTerms()).toEqual(['改札', '改札口']);
});

describe('filters and order (5.2)', () => {
  const choose = async (name: string) => {
    await fireEvent.press(screen.getByRole('radio', { name }));
    await act(async () => {});
  };

  test('picking a status lists matching words without typing', async () => {
    const studied = createCard(db, { term: '改札' });
    createCard(db, { term: '駅' });
    gradeCard(db, studied.id, 'again');
    await openSearch();
    await choose('New');
    expect(resultTerms()).toEqual(['駅']);
    await choose('Learning');
    expect(resultTerms()).toEqual(['改札']);
    expect(screen.queryByRole('radio', { name: 'Due today' })).toBeNull();
    await choose('All');
    expect(resultTerms()).toEqual([]); // back to the hint
    expect(screen.getByText(/pick a filter/)).toBeOnTheScreen();
  });

  test('picking a folder lists its words; the Inbox has its own chip', async () => {
    const station = createFolder(db, '駅');
    createCard(db, { term: '改札', folderId: station.id });
    createCard(db, { term: '傘' });
    await openSearch();
    await choose('駅');
    expect(resultTerms()).toEqual(['改札']);
    await choose('Inbox');
    expect(resultTerms()).toEqual(['傘']);
  });

  test('the sort can be changed, and "Best match" only appears while typing', async () => {
    createCard(db, { term: 'いぬ' }, new Date(2026, 11, 1));
    createCard(db, { term: 'アイス' }, new Date(2026, 11, 2));
    await openSearch();
    await choose('Inbox');
    expect(screen.queryByRole('radio', { name: 'Best match' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Newest' })).toBeSelected();
    expect(resultTerms()).toEqual(['アイス', 'いぬ']);
    await choose('Oldest');
    expect(resultTerms()).toEqual(['いぬ', 'アイス']);
    await type('い');
    expect(screen.getByRole('radio', { name: 'Best match' })).toBeOnTheScreen();
  });

  test('the list follows studying: a card answered elsewhere leaves "New"', async () => {
    const card = createCard(db, { term: '改札' });
    await openSearch();
    await choose('New');
    expect(resultTerms()).toEqual(['改札']);
    gradeCard(db, card.id, 'good');
    await databaseChanged('review_states');
    expect(resultTerms()).toEqual([]);
  });

  test('when nothing fits the filters, it says so', async () => {
    createCard(db, { term: '傘' });
    await openSearch();
    await choose('Memory established');
    expect(screen.getByText('No words fit these filters.')).toBeOnTheScreen();
  });
});

test('search results show each card’s last answer', async () => {
  const card = createCard(db, { term: '改札' });
  gradeCard(db, card.id, 'easy');
  await openSearch();
  await type('改札');
  expect(screen.getByTestId('last-grade')).toHaveTextContent('Easy');
});
