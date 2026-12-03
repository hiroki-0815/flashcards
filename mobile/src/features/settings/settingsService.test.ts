// Task 2B.2: the learning language and the app language are saved on the device.
import type { DatabaseSync } from 'node:sqlite';

import { createTestDrizzle } from '@/db/testDb';
import type { Db } from '@/db/types';

import {
  getSettings,
  resolveAppLanguage,
  setAppLanguage,
  setLearningLanguage,
} from './settingsService';

let db: Db;
let sqlite: DatabaseSync;

beforeEach(async () => {
  ({ db, sqlite } = await createTestDrizzle());
});

const storeRaw = (key: string, value: string) =>
  sqlite.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(key, value);

describe('learning language', () => {
  test('nothing is chosen on a fresh install (first launch asks; nothing preselected)', () => {
    expect(getSettings(db).learningLanguage).toBeNull();
  });

  test('a chosen language is kept', () => {
    setLearningLanguage(db, 'en');
    expect(getSettings(db).learningLanguage).toBe('en');
  });

  test('switching back and forth keeps the latest choice, stored once', () => {
    setLearningLanguage(db, 'en');
    setLearningLanguage(db, 'ja');
    expect(getSettings(db).learningLanguage).toBe('ja');
    expect(sqlite.prepare('SELECT count(*) AS n FROM app_settings').get()).toEqual({ n: 1 });
  });

  test('an unknown stored value counts as not chosen', () => {
    storeRaw('learning_language', 'fr');
    expect(getSettings(db).learningLanguage).toBeNull();
  });

  test('changing the learning language never touches cards or folders', async () => {
    sqlite
      .prepare(
        "INSERT INTO cards (id, term, term_normalized, created_at, updated_at) VALUES ('c1', '改札', '改札', 1, 1)",
      )
      .run();
    const before = sqlite.prepare('SELECT * FROM cards').all();
    setLearningLanguage(db, 'en');
    expect(sqlite.prepare('SELECT * FROM cards').all()).toEqual(before);
  });
});

describe('app language', () => {
  test('follows the phone by default', () => {
    expect(getSettings(db).appLanguage).toBe('system');
  });

  test('a pinned language is kept, and setting it does not change the learning language', () => {
    setLearningLanguage(db, 'ja');
    setAppLanguage(db, 'en');
    expect(getSettings(db)).toEqual({ learningLanguage: 'ja', appLanguage: 'en' });
  });

  test('an unknown stored value falls back to following the phone', () => {
    storeRaw('app_language', 'klingon');
    expect(getSettings(db).appLanguage).toBe('system');
  });

  test('"system" uses the phone: a Japanese phone gets Japanese, an unsupported one English', () => {
    expect(resolveAppLanguage('system', ['ja-JP'])).toBe('ja');
    expect(resolveAppLanguage('system', ['fr-FR', 'ja-JP'])).toBe('ja');
    expect(resolveAppLanguage('system', ['fr-FR'])).toBe('en');
  });

  test('a pinned language wins over the phone', () => {
    expect(resolveAppLanguage('en', ['ja-JP'])).toBe('en');
    expect(resolveAppLanguage('ja', ['en-US'])).toBe('ja');
  });
});
