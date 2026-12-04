// Task 2B.2: Settings screen with Learning and App language. Real screen and SQLite database;
// only the phone's language list (native) is faked.
import type { DatabaseSync } from 'node:sqlite';

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { DatabaseGate } from '@/db/DatabaseGate';
import { databaseChanged } from '@/db/testChangeListeners';
import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';
import { i18n } from '@/lib/i18n';

import { applyStoredAppLanguage } from './startup';
import { SettingsScreen } from './components/SettingsScreen';
import { getDesiredRetention, getSettings, setAppLanguage } from './settingsService';

const mockDb: { current?: Db } = {};
jest.mock('@/db/client', () => ({
  get db() {
    return mockDb.current;
  },
  sqliteConnection: {},
}));
jest.mock('expo-sqlite', () => jest.requireActual('@/db/testChangeListeners').expoSqliteMock);

const mockPhone = { languages: ['en-US'] };
jest.mock('expo-localization', () => ({
  // The i18n setup reads this while loading, before mockPhone exists: default to English.
  getLocales: () =>
    (mockPhone?.languages ?? ['en-US']).map((tag) => ({ languageCode: tag.split('-')[0] })),
}));

// The gate's migrations are covered by the DB tests; here only the startup order matters.
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: async () => {} }));
jest.mock('@/db/migrateSafely', () => ({
  migrateSafely: (_connection: unknown, run: () => Promise<void>) => run(),
}));

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
  mockDb.current = db;
  mockPhone.languages = ['en-US'];
  await i18n.changeLanguage('en');
});

afterAll(() => i18n.changeLanguage('en'));

const section = (testID: string) => within(screen.getByTestId(testID));
const learning = () => section('settings-learning');
const appLanguage = () => section('settings-app-language');

async function choose(rows: ReturnType<typeof section>, name: string) {
  await fireEvent.press(rows.getByRole('button', { name }));
  await databaseChanged('app_settings');
}

describe('Learning', () => {
  test('on a fresh install nothing is chosen yet', async () => {
    await render(<SettingsScreen />);
    expect(learning().getByRole('button', { name: '日本語' })).not.toBeSelected();
    expect(learning().getByRole('button', { name: 'English' })).not.toBeSelected();
  });

  test('choosing English checks it and saves it', async () => {
    await render(<SettingsScreen />);
    await choose(learning(), 'English');
    expect(learning().getByRole('button', { name: 'English' })).toBeSelected();
    expect(learning().getByRole('button', { name: '日本語' })).not.toBeSelected();
    expect(getSettings(db).learningLanguage).toBe('en');
  });

  test('switching back to Japanese keeps every card', async () => {
    sqlite
      .prepare(
        "INSERT INTO cards (id, term, term_normalized, created_at, updated_at) VALUES ('c1', '改札', '改札', 1, 1)",
      )
      .run();
    const before = sqlite.prepare('SELECT * FROM cards').all();
    await render(<SettingsScreen />);
    await choose(learning(), 'English');
    await choose(learning(), '日本語');
    expect(getSettings(db).learningLanguage).toBe('ja');
    expect(sqlite.prepare('SELECT * FROM cards').all()).toEqual(before);
  });

  test('choosing a learning language does not change the app language', async () => {
    await render(<SettingsScreen />);
    await choose(learning(), '日本語');
    expect(i18n.language).toBe('en');
    expect(screen.getByText('Learning')).toBeOnTheScreen();
  });
});

describe('App language', () => {
  test('follows the iPhone by default', async () => {
    await render(<SettingsScreen />);
    expect(appLanguage().getByRole('button', { name: 'Same as iPhone' })).toBeSelected();
  });

  test('choosing 日本語 switches the app text right away and saves it', async () => {
    await render(<SettingsScreen />);
    await choose(appLanguage(), '日本語');
    expect(screen.getByText('学習する言語')).toBeOnTheScreen();
    expect(appLanguage().getByRole('button', { name: '日本語' })).toBeSelected();
    expect(getSettings(db).appLanguage).toBe('ja');
  });

  test('"Same as iPhone" on a Japanese iPhone after pinning English shows Japanese', async () => {
    mockPhone.languages = ['ja-JP'];
    await render(<SettingsScreen />);
    await choose(appLanguage(), 'English');
    expect(screen.getByText('Learning')).toBeOnTheScreen();
    await choose(appLanguage(), 'Same as iPhone');
    expect(screen.getByText('学習する言語')).toBeOnTheScreen();
    expect(getSettings(db).appLanguage).toBe('system');
  });
});

function FirstScreen() {
  const { t } = useTranslation();
  return <Text>{t('settings.learningTitle')}</Text>;
}

describe('at startup', () => {
  test('the app waits for slow startup work before showing the first screen', async () => {
    let finish = () => {};
    const slow = () => new Promise<void>((resolve) => (finish = resolve));
    await render(
      <DatabaseGate onReady={slow}>
        <FirstScreen />
      </DatabaseGate>,
    );
    await act(async () => {});
    expect(screen.queryByText('Learning')).not.toBeOnTheScreen();
    await act(async () => finish());
    expect(screen.getByText('Learning')).toBeOnTheScreen();
  });

  test('a saved app language is used even when the iPhone is in another language', async () => {
    setAppLanguage(db, 'ja');
    mockPhone.languages = ['en-US'];
    await applyStoredAppLanguage();
    expect(i18n.language).toBe('ja');
  });

  test('the first screen appears only after the saved language is applied (no flash)', async () => {
    setAppLanguage(db, 'ja');
    await render(
      <DatabaseGate onReady={applyStoredAppLanguage}>
        <FirstScreen />
      </DatabaseGate>,
    );
    await act(async () => {});
    expect(screen.getByText('学習する言語')).toBeOnTheScreen();
    expect(screen.queryByText('Learning')).not.toBeOnTheScreen();
  });
});

describe('Memory target', () => {
  const memory = () => section('settings-memory-target');

  test('Standard is checked by default; choosing High saves it', async () => {
    await render(<SettingsScreen />);
    expect(memory().getByRole('button', { name: 'Standard (90 %)' })).toBeSelected();
    await choose(memory(), 'High (95 %)');
    expect(memory().getByRole('button', { name: 'High (95 %)' })).toBeSelected();
    expect(memory().getByRole('button', { name: 'Standard (90 %)' })).not.toBeSelected();
    expect(getDesiredRetention(db)).toBe(0.95);
  });
});
