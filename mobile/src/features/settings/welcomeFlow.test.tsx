// Task 2B.3: the first launch asks "What are you learning?" with two equal choices, nothing
// preselected. Real root layout, router and SQLite database.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import RootLayout from '@/app/_layout';
import WelcomeScreen from '@/app/welcome';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';

import { getSettings, setLearningLanguage } from './settingsService';

// The root layout imports the Tailwind stylesheet, which Jest cannot parse (styles are not tested).
jest.mock('@/global.css', () => ({}));

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
  sqliteConnection: {},
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);
// Migrations are covered by the DB tests (createTestDrizzle applies them).
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: async () => {} }));
jest.mock('@/db/migrateSafely', () => ({
  migrateSafely: (_connection: unknown, run: () => Promise<void>) => run(),
}));

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
});

const Home = () => <Text>Home screen</Text>;

async function launchApp() {
  await renderRouter(
    {
      _layout: RootLayout,
      welcome: WelcomeScreen,
      '(tabs)/_layout': () => <Slot />,
      '(tabs)/index': Home,
      inbox: () => <Text>Inbox screen</Text>,
    },
    { initialUrl: '/' },
  );
  await act(async () => {});
}

const choice = (name: string) => screen.getByRole('button', { name });

test('a fresh install opens on the question, with both choices and neither selected', async () => {
  await launchApp();
  expect(screen).toHavePathname('/welcome');
  expect(screen.getByText('What are you learning?')).toBeOnTheScreen();
  for (const name of ['日本語', 'English']) {
    expect(choice(name)).toBeOnTheScreen();
    expect(choice(name)).not.toBeSelected();
  }
  expect(screen.queryByText('Home screen')).not.toBeOnTheScreen();
});

test.each([
  ['English', 'en'],
  ['日本語', 'ja'],
] as const)('tapping %s saves it and opens the app', async (name, language) => {
  await launchApp();
  await fireEvent.press(choice(name));
  await databaseChanged('app_settings');
  expect(getSettings(db).learningLanguage).toBe(language);
  expect(screen.getByText('Home screen')).toBeOnTheScreen();
});

test('once chosen, the app opens normally next time (no question)', async () => {
  setLearningLanguage(db, 'en');
  await launchApp();
  expect(screen).toHavePathname('/');
  expect(screen.getByText('Home screen')).toBeOnTheScreen();
});

test('an existing library (from before this choice) opens normally, learning Japanese', async () => {
  sqlite
    .prepare(
      "INSERT INTO cards (id, term, term_normalized, created_at, updated_at) VALUES ('c1', '改札', '改札', 1, 1)",
    )
    .run();
  await launchApp();
  expect(screen.getByText('Home screen')).toBeOnTheScreen();
  expect(getSettings(db).learningLanguage).toBe('ja');
});

test('other screens cannot be opened before choosing (e.g. from a link)', async () => {
  await renderRouter(
    {
      _layout: RootLayout,
      welcome: WelcomeScreen,
      '(tabs)/_layout': () => <Slot />,
      '(tabs)/index': Home,
      inbox: () => <Text>Inbox screen</Text>,
    },
    { initialUrl: '/inbox' },
  );
  await act(async () => {});
  expect(screen).toHavePathname('/welcome');
  expect(screen.queryByText('Inbox screen')).not.toBeOnTheScreen();
});
