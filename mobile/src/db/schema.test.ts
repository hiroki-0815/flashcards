// Data rules from docs/development-plan.md §6 and docs/product.md (decision log),
// tested against the real migration SQL in a real SQLite database.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { createTestDb, readJournal, readMigrationSql, upgradeTestDb } from './testDb';

const NOW = Date.UTC(2026, 11, 2, 8, 30);

function insertFolder(db: DatabaseSync, id: string, parentId: string | null = null) {
  db.prepare(
    'INSERT INTO folders (id, parent_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, parentId, `Folder ${id}`, NOW, NOW);
}

function insertCard(db: DatabaseSync, id: string, folderId: string | null = null, term = '改札') {
  db.prepare(
    'INSERT INTO cards (id, folder_id, term, term_normalized, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, folderId, term, term, NOW, NOW);
}

function insertReviewState(db: DatabaseSync, cardId: string, extra: { reps?: number } = {}) {
  db.prepare('INSERT INTO review_states (card_id, due, reps, updated_at) VALUES (?, ?, ?, ?)').run(
    cardId,
    NOW,
    extra.reps ?? 0,
    NOW,
  );
}

const inboxTerms = (db: DatabaseSync) =>
  db
    .prepare('SELECT term FROM cards WHERE folder_id IS NULL AND deleted_at IS NULL ORDER BY term')
    .all()
    .map((r) => r.term);

const countRows = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('migration files', () => {
  test('every journal entry has its SQL file and is registered in migrations.js', async () => {
    const registry = readFileSync(join(__dirname, 'migrations', 'migrations.js'), 'utf8');
    for (const entry of readJournal()) {
      expect(() => readMigrationSql(entry.tag)).not.toThrow();
      expect(registry).toContain(`'./${entry.tag}.sql'`);
    }
  });

  test('journal entries are in order, so the phone applies them in the right sequence', async () => {
    const entries = readJournal();
    entries.forEach((entry, i) => {
      expect(entry.idx).toBe(i);
      if (i > 0) expect(entry.when).toBeGreaterThan(entries[i - 1].when);
    });
  });

  test('all migrations apply cleanly to a brand-new database', async () => {
    await expect(createTestDb()).resolves.toBeDefined();
  });
});

describe('Inbox (virtual: cards with no folder)', () => {
  test('a card created without a folder is in the Inbox', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1', null, '駅');
    expect(inboxTerms(db)).toEqual(['駅']);
  });

  test('a card inside a folder is not in the Inbox', async () => {
    const db = await createTestDb();
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1', 'お茶');
    expect(inboxTerms(db)).toEqual([]);
  });

  test('the Inbox needs no database row: an empty database has zero folders', async () => {
    const db = await createTestDb();
    expect(countRows(db, 'folders')).toBe(0);
  });
});

describe('vocabulary and progress are never lost', () => {
  test('if a folder row is hard-deleted, its cards fall back to the Inbox with progress intact', async () => {
    const db = await createTestDb();
    insertFolder(db, 'food');
    insertCard(db, 'c1', 'food', 'お茶');
    insertReviewState(db, 'c1', { reps: 7 });

    db.prepare('DELETE FROM folders WHERE id = ?').run('food');

    expect(inboxTerms(db)).toEqual(['お茶']);
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 7,
    });
  });

  test('hard-deleting a parent folder also removes its subfolders, and their cards go to the Inbox', async () => {
    const db = await createTestDb();
    insertFolder(db, 'work');
    insertFolder(db, 'meetings', 'work');
    insertFolder(db, 'minutes', 'meetings');
    insertCard(db, 'c1', 'minutes', '議事録');

    db.prepare('DELETE FROM folders WHERE id = ?').run('work');

    expect(countRows(db, 'folders')).toBe(0);
    expect(inboxTerms(db)).toEqual(['議事録']);
  });

  test('moving a card to another folder keeps its review progress', async () => {
    const db = await createTestDb();
    insertFolder(db, 'a');
    insertFolder(db, 'b');
    insertCard(db, 'c1', 'a');
    insertReviewState(db, 'c1', { reps: 3 });

    db.prepare('UPDATE cards SET folder_id = ? WHERE id = ?').run('b', 'c1');

    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 3,
    });
  });

  test('data written by earlier migrations survives every later migration', async () => {
    // Simulates a user who installed an older version and then updates the app.
    const entries = readJournal();
    const cardsMigration = entries.findIndex((e) => e.tag.includes('cards'));
    const db = await createTestDb(cardsMigration + 1);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1', '乗り換え');
    insertReviewState(db, 'c1', { reps: 5 });

    // The app update: apply every later migration the way the phone does.
    await upgradeTestDb(db, cardsMigration + 1);

    expect(db.prepare('SELECT term, folder_id FROM cards WHERE id = ?').get('c1')).toEqual({
      term: '乗り換え',
      folder_id: 'f1',
    });
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 5,
    });
  });
});

describe('integrity rules', () => {
  test('deleting a card removes its review progress (no orphaned progress rows)', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1');
    insertReviewState(db, 'c1');

    db.prepare('DELETE FROM cards WHERE id = ?').run('c1');

    expect(countRows(db, 'review_states')).toBe(0);
  });

  test('a card cannot point to a folder that does not exist', async () => {
    const db = await createTestDb();
    expect(() => insertCard(db, 'c1', 'missing-folder')).toThrow(/FOREIGN KEY/);
  });

  test('a folder cannot have a parent that does not exist', async () => {
    const db = await createTestDb();
    expect(() => insertFolder(db, 'f1', 'missing-parent')).toThrow(/FOREIGN KEY/);
  });

  test('progress cannot exist for a card that does not exist', async () => {
    const db = await createTestDb();
    expect(() => insertReviewState(db, 'missing-card')).toThrow(/FOREIGN KEY/);
  });

  test('a card has at most one progress row', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1');
    insertReviewState(db, 'c1');
    expect(() => insertReviewState(db, 'c1')).toThrow(/UNIQUE|PRIMARY KEY/);
  });

  test('a card must have a term', async () => {
    const db = await createTestDb();
    expect(() =>
      db
        .prepare(
          'INSERT INTO cards (id, term_normalized, created_at, updated_at) VALUES (?, ?, ?, ?)',
        )
        .run('c1', 'x', NOW, NOW),
    ).toThrow(/NOT NULL/);
  });

  test('card source only accepts manual, ai_text or ai_image', async () => {
    const db = await createTestDb();
    expect(() =>
      db
        .prepare(
          'INSERT INTO cards (id, term, term_normalized, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run('c1', '駅', '駅', 'imported-from-somewhere', NOW, NOW),
    ).toThrow(/CHECK/);
  });

  test('review state only accepts FSRS states 0–3 (New, Learning, Review, Relearning)', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1');
    expect(() =>
      db
        .prepare('INSERT INTO review_states (card_id, due, state, updated_at) VALUES (?, ?, ?, ?)')
        .run('c1', NOW, 4, NOW),
    ).toThrow(/CHECK/);
  });
});

describe('defaults for a new card', () => {
  test('a new card starts with no examples, source "manual", and stores Japanese text unchanged', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1', null, 'ｶﾞｲｺｸｼﾞﾝ　外国人');
    expect(db.prepare('SELECT term, examples, source FROM cards WHERE id = ?').get('c1')).toEqual({
      term: 'ｶﾞｲｺｸｼﾞﾝ　外国人',
      examples: '[]',
      source: 'manual',
    });
  });

  test('new progress starts as a never-reviewed card (state New, zero reps and lapses)', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1');
    insertReviewState(db, 'c1');
    expect(
      db
        .prepare('SELECT state, reps, lapses, last_review FROM review_states WHERE card_id = ?')
        .get('c1'),
    ).toEqual({ state: 0, reps: 0, lapses: 0, last_review: null });
  });
});

describe('learning language upgrade (Task 2B.1): existing data survives, unchanged', () => {
  /** A database as it was on phones before Task 2B.1, so the test keeps working as migrations are added. */
  async function createPre2B1Db() {
    const before = readJournal().findIndex((e) => e.tag.includes('learning_language'));
    expect(before).toBeGreaterThan(0); // the migration exists
    return { db: await createTestDb(before), before };
  }

  function insertCardWithExamples(db: DatabaseSync, id: string, examplesJson: string, extra = {}) {
    const row = { folderId: null as string | null, deletedAt: null as number | null, ...extra };
    db.prepare(
      `INSERT INTO cards (id, folder_id, term, term_normalized, examples, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, row.folderId, '改札', '改札', examplesJson, NOW, NOW, row.deletedAt);
  }

  const examplesOf = (db: DatabaseSync, id: string) =>
    JSON.parse(
      (db.prepare('SELECT examples FROM cards WHERE id = ?').get(id) as { examples: string })
        .examples,
    );

  test('existing cards and folders become Japanese', async () => {
    const { db, before } = await createPre2B1Db();
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    await upgradeTestDb(db, before);
    expect(db.prepare('SELECT language FROM cards WHERE id = ?').get('c1')).toEqual({
      language: 'ja',
    });
    expect(db.prepare('SELECT language FROM folders WHERE id = ?').get('f1')).toEqual({
      language: 'ja',
    });
  });

  test('examples keep their text and order under the new names (sentence, translation)', async () => {
    const { db, before } = await createPre2B1Db();
    insertCardWithExamples(
      db,
      'c1',
      JSON.stringify([
        { ja: '改札で待ってて。', en: 'Wait at the ticket gate.' },
        { ja: '改札を出たら右です。', en: '' },
        { ja: '「改札」は“gate”。', en: 'Quotes "and" \\ backslashes survive.' },
      ]),
    );
    await upgradeTestDb(db, before);
    expect(examplesOf(db, 'c1')).toEqual([
      { sentence: '改札で待ってて。', translation: 'Wait at the ticket gate.' },
      { sentence: '改札を出たら右です。', translation: '' },
      { sentence: '「改札」は“gate”。', translation: 'Quotes "and" \\ backslashes survive.' },
    ]);
  });

  test('many examples keep their order (not just the first few)', async () => {
    const { db, before } = await createPre2B1Db();
    const many = Array.from({ length: 25 }, (_, i) => ({ ja: `例文${i}`, en: `example ${i}` }));
    insertCardWithExamples(db, 'c1', JSON.stringify(many));
    await upgradeTestDb(db, before);
    expect(examplesOf(db, 'c1').map((e: { sentence: string }) => e.sentence)).toEqual(
      many.map((e) => e.ja),
    );
  });

  test('a card without examples keeps an empty list', async () => {
    const { db, before } = await createPre2B1Db();
    insertCard(db, 'c1');
    await upgradeTestDb(db, before);
    expect(examplesOf(db, 'c1')).toEqual([]);
  });

  test('an example with a missing translation gets an empty one, not null', async () => {
    const { db, before } = await createPre2B1Db();
    insertCardWithExamples(db, 'c1', JSON.stringify([{ ja: '駅' }]));
    await upgradeTestDb(db, before);
    expect(examplesOf(db, 'c1')).toEqual([{ sentence: '駅', translation: '' }]);
  });

  test('cards in folders, deleted cards and progress are all kept exactly', async () => {
    const { db, before } = await createPre2B1Db();
    insertFolder(db, 'f1');
    insertCardWithExamples(db, 'live', JSON.stringify([{ ja: 'a', en: 'b' }]), { folderId: 'f1' });
    insertCardWithExamples(db, 'gone', JSON.stringify([{ ja: 'c', en: 'd' }]), { deletedAt: NOW });
    insertReviewState(db, 'live', { reps: 7 });
    const progressBefore = db.prepare('SELECT * FROM review_states').all();

    await upgradeTestDb(db, before);

    expect(db.prepare('SELECT id, folder_id, deleted_at FROM cards ORDER BY id').all()).toEqual([
      { id: 'gone', folder_id: null, deleted_at: NOW },
      { id: 'live', folder_id: 'f1', deleted_at: null },
    ]);
    expect(examplesOf(db, 'gone')).toEqual([{ sentence: 'c', translation: 'd' }]);
    expect(db.prepare('SELECT * FROM review_states').all()).toEqual(progressBefore);
  });

  test('only Japanese or English is accepted as a language', async () => {
    const db = await createTestDb();
    insertFolder(db, 'f1');
    insertCard(db, 'c1');
    expect(() => db.prepare("UPDATE cards SET language = 'fr' WHERE id = 'c1'").run()).toThrow();
    expect(() => db.prepare("UPDATE folders SET language = 'fr' WHERE id = 'f1'").run()).toThrow();
    expect(() =>
      db.prepare("UPDATE cards SET language = 'en' WHERE id = 'c1'").run(),
    ).not.toThrow();
  });

  test('a new card or folder without a language is Japanese (default)', async () => {
    const db = await createTestDb();
    insertFolder(db, 'f1');
    insertCard(db, 'c1');
    expect(db.prepare('SELECT language FROM cards').get()).toEqual({ language: 'ja' });
    expect(db.prepare('SELECT language FROM folders').get()).toEqual({ language: 'ja' });
  });
});

describe('study sessions (Task 4.5)', () => {
  // A development phone ran an earlier copy of migration 0006 (identical SQL, another
  // timestamp), so the table and index already exist when 0006 runs: it must not fail.
  test('migration 0006 succeeds when study_sessions already exists, and keeps its rows', async () => {
    const index = readJournal().findIndex((e) => e.tag === '0006_study_sessions');
    const db = await createTestDb(index + 1);
    db.prepare(
      `INSERT INTO study_sessions (id, language, scope, mode, card_ids, position, elapsed_ms, started_at, updated_at)
       VALUES ('s1', 'ja', 'library', 'due', '[]', 0, 0, ?, ?)`,
    ).run(NOW, NOW);
    await expect(upgradeTestDb(db, index, index + 1)).resolves.toBeUndefined();
    expect(countRows(db, 'study_sessions')).toBe(1);
  });
});

describe('card order upgrade (Task 3.7): existing cards keep everything', () => {
  test('cards from before custom order keep content, folder and progress, all at position 0', async () => {
    const before = readJournal().findIndex((e) => e.tag.includes('card_position'));
    expect(before).toBeGreaterThan(0); // the migration exists
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1', '乗り換え');
    insertCard(db, 'c2', null, '改札');
    insertReviewState(db, 'c1', { reps: 3 });

    await upgradeTestDb(db, before);

    expect(db.prepare('SELECT id, folder_id, term, position FROM cards ORDER BY id').all()).toEqual(
      [
        { id: 'c1', folder_id: 'f1', term: '乗り換え', position: 0 },
        { id: 'c2', folder_id: null, term: '改札', position: 0 },
      ],
    );
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 3,
    });
  });
});

describe('study plans (Phase 7B P1): goals saved by 7B.1 move into plans', () => {
  /** A database as phones had it with 7B.1 (goals as JSON in app_settings). */
  async function createPrePlansDb() {
    const before = readJournal().findIndex((e) => e.tag.includes('study_plans'));
    expect(before).toBeGreaterThan(0);
    return { db: await createTestDb(before), before };
  }
  const setSetting = (db: DatabaseSync, key: string, value: string) =>
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(key, value);
  const plans = (db: DatabaseSync) =>
    db
      .prepare(
        `SELECT p.language, p.status, p.deadline, p.started_on, p.minutes_per_day, p.reminder_times,
                p.final_check, t.kind, t.folder_id
         FROM study_plans p JOIN study_plan_targets t ON t.plan_id = p.id ORDER BY p.language`,
      )
      .all();

  test("each language's goal becomes an active plan with the same place and days", async () => {
    const { db, before } = await createPrePlansDb();
    insertFolder(db, 'f1');
    setSetting(
      db,
      'study_goal_ja',
      JSON.stringify({
        scope: { kind: 'folder', folderId: 'f1' },
        deadline: '2026-12-17',
        startedOn: '2026-12-04',
      }),
    );
    setSetting(
      db,
      'study_goal_en',
      JSON.stringify({
        scope: { kind: 'library' },
        deadline: '2026-12-31',
        startedOn: '2026-12-01',
      }),
    );
    await upgradeTestDb(db, before);

    expect(plans(db)).toEqual([
      {
        language: 'en',
        status: 'active',
        deadline: '2026-12-31',
        started_on: '2026-12-01',
        minutes_per_day: null,
        reminder_times: '[]',
        final_check: 0,
        kind: 'library',
        folder_id: null,
      },
      {
        language: 'ja',
        status: 'active',
        deadline: '2026-12-17',
        started_on: '2026-12-04',
        minutes_per_day: null,
        reminder_times: '[]',
        final_check: 0,
        kind: 'folder',
        folder_id: 'f1',
      },
    ]);
    expect(
      db.prepare("SELECT count(*) AS n FROM app_settings WHERE key LIKE 'study_goal_%'").get(),
    ).toEqual({ n: 0 });
  });

  test('an Inbox goal becomes an inbox target', async () => {
    const { db, before } = await createPrePlansDb();
    setSetting(
      db,
      'study_goal_ja',
      JSON.stringify({
        scope: { kind: 'folder', folderId: null },
        deadline: '2026-12-17',
        startedOn: '2026-12-04',
      }),
    );
    await upgradeTestDb(db, before);
    expect(plans(db)).toEqual([expect.objectContaining({ kind: 'inbox', folder_id: null })]);
  });

  test('the new plans have unique UUID-shaped ids', async () => {
    const { db, before } = await createPrePlansDb();
    setSetting(
      db,
      'study_goal_ja',
      JSON.stringify({
        scope: { kind: 'library' },
        deadline: '2026-12-17',
        startedOn: '2026-12-04',
      }),
    );
    setSetting(
      db,
      'study_goal_en',
      JSON.stringify({
        scope: { kind: 'library' },
        deadline: '2026-12-17',
        startedOn: '2026-12-04',
      }),
    );
    await upgradeTestDb(db, before);
    const ids = db
      .prepare('SELECT id FROM study_plans UNION ALL SELECT id FROM study_plan_targets')
      .all()
      .map((r) => r.id as string);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('damaged goals are dropped without failing the update; other settings and all cards stay', async () => {
    const { db, before } = await createPrePlansDb();
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1', '乗り換え');
    insertReviewState(db, 'c1', { reps: 4 });
    setSetting(db, 'study_goal_ja', '{not json');
    setSetting(
      db,
      'study_goal_en',
      JSON.stringify({ scope: { kind: 'x' }, deadline: '2026-12-17', startedOn: '2026-12-04' }),
    );
    setSetting(db, 'learning_language', 'ja');
    await upgradeTestDb(db, before);

    expect(countRows(db, 'study_plans')).toBe(0);
    expect(
      db.prepare("SELECT value FROM app_settings WHERE key = 'learning_language'").get(),
    ).toEqual({ value: 'ja' });
    expect(db.prepare('SELECT term, folder_id FROM cards WHERE id = ?').get('c1')).toEqual({
      term: '乗り換え',
      folder_id: 'f1',
    });
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 4,
    });
  });

  test.each([
    [
      'a date that is not a day',
      { scope: { kind: 'library' }, deadline: 'soon', startedOn: '2026-12-04' },
    ],
    ['a missing start day', { scope: { kind: 'library' }, deadline: '2026-12-17' }],
    [
      'a folder id that is a number',
      { scope: { kind: 'folder', folderId: 5 }, deadline: '2026-12-17', startedOn: '2026-12-04' },
    ],
  ])('a goal with %s is dropped', async (_name, goal) => {
    const { db, before } = await createPrePlansDb();
    setSetting(db, 'study_goal_ja', JSON.stringify(goal));
    await upgradeTestDb(db, before);
    expect(countRows(db, 'study_plans')).toBe(0);
  });

  test('without a saved goal nothing is created', async () => {
    const { db, before } = await createPrePlansDb();
    await upgradeTestDb(db, before);
    expect(countRows(db, 'study_plans')).toBe(0);
  });
});

describe('study plan rules', () => {
  const insertPlan = (db: DatabaseSync, id: string, language: string, status: string) =>
    db
      .prepare(
        `INSERT INTO study_plans (id, language, status, deadline, started_on, created_at, updated_at)
         VALUES (?, ?, ?, '2026-12-17', '2026-12-04', ?, ?)`,
      )
      .run(id, language, status, NOW, NOW);

  test('a language has at most one current (active or paused) plan', async () => {
    const db = await createTestDb();
    insertPlan(db, 'p1', 'ja', 'active');
    expect(() => insertPlan(db, 'p2', 'ja', 'active')).toThrow(/UNIQUE/);
    expect(() => insertPlan(db, 'p3', 'ja', 'paused')).toThrow(/UNIQUE/);
    insertPlan(db, 'p4', 'en', 'active');
    insertPlan(db, 'p5', 'ja', 'ended');
    insertPlan(db, 'p6', 'ja', 'cancelled');
    expect(countRows(db, 'study_plans')).toBe(4);
  });

  test('only known statuses, positive minutes', async () => {
    const db = await createTestDb();
    expect(() => insertPlan(db, 'p1', 'ja', 'done')).toThrow(/CHECK/);
    insertPlan(db, 'p2', 'ja', 'active');
    expect(() =>
      db.prepare('UPDATE study_plans SET minutes_per_day = 0 WHERE id = ?').run('p2'),
    ).toThrow(/CHECK/);
  });

  test('a folder target needs a folder id; library and inbox targets have none', async () => {
    const db = await createTestDb();
    insertPlan(db, 'p1', 'ja', 'active');
    const target = (id: string, kind: string, folderId: string | null) =>
      db
        .prepare(
          'INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(id, 'p1', kind, folderId, NOW, NOW);
    expect(() => target('t1', 'folder', null)).toThrow(/CHECK/);
    expect(() => target('t2', 'inbox', 'f1')).toThrow(/CHECK/);
    target('t3', 'folder', 'gone-folder'); // no foreign key: a deleted folder never breaks a plan
    target('t4', 'library', null);
    expect(countRows(db, 'study_plan_targets')).toBe(2);
  });

  test('deleting a folder row keeps the plan and its target', async () => {
    const db = await createTestDb();
    insertFolder(db, 'f1');
    insertPlan(db, 'p1', 'ja', 'active');
    db.prepare(
      "INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at) VALUES ('t1', 'p1', 'folder', 'f1', ?, ?)",
    ).run(NOW, NOW);
    db.prepare("DELETE FROM folders WHERE id = 'f1'").run();
    expect(countRows(db, 'study_plan_targets')).toBe(1);
  });
});

describe('session purpose and answer sessions (Phase 7B P7)', () => {
  test('existing sessions become normal study sessions and existing answers keep their data', async () => {
    const before = readJournal().findIndex((e) => e.tag.includes('session_purpose'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertCard(db, 'c1', null, '改札');
    insertReviewState(db, 'c1', { reps: 2 });
    db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, state_before, due_before, stability, difficulty,
         scheduled_days, reviewed_at, created_at, updated_at)
       VALUES ('l1', 'c1', 3, 2, ?, 5, 5, 3, ?, ?, ?)`,
    ).run(NOW, NOW, NOW, NOW);
    db.prepare(
      `INSERT INTO study_sessions (id, language, scope, folder_id, mode, card_ids, position,
         time_limit_sec, elapsed_ms, started_at, ended_at, updated_at)
       VALUES ('s1', 'ja', 'library', NULL, 'due', '["c1"]', 1, NULL, 9000, ?, NULL, ?)`,
    ).run(NOW, NOW);
    await upgradeTestDb(db, before);

    expect(
      db
        .prepare('SELECT purpose, plan_id, card_ids, position, elapsed_ms FROM study_sessions')
        .get(),
    ).toEqual({
      purpose: 'study',
      plan_id: null,
      card_ids: '["c1"]',
      position: 1,
      elapsed_ms: 9000,
    });
    expect(db.prepare('SELECT rating, stability, session_id FROM review_logs').get()).toEqual({
      rating: 3,
      stability: 5,
      session_id: null,
    });
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 2,
    });
  });
});

describe('goals with fewer words (C8): plan scope and plan words', () => {
  const insertPlan = (db: DatabaseSync, id: string, status = 'active') =>
    db
      .prepare(
        `INSERT INTO study_plans (id, language, status, deadline, started_on, minutes_per_day,
           reminder_times, final_check, created_at, updated_at)
         VALUES (?, 'ja', ?, '2026-12-17', '2026-12-04', 15, '["07:30"]', 1, ?, ?)`,
      )
      .run(id, status, NOW, NOW);

  test('existing goals become whole-folder goals and keep everything; cards and progress stay', async () => {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0011_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    insertReviewState(db, 'c1', { reps: 4 });
    insertPlan(db, 'p1');
    insertPlan(db, 'p0', 'ended');
    db.prepare(
      `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
       VALUES ('t1', 'p1', 'folder', 'f1', ?, ?)`,
    ).run(NOW, NOW);
    await upgradeTestDb(db, before);

    expect(
      db
        .prepare(
          `SELECT id, status, scope, deadline, minutes_per_day, reminder_times, final_check
           FROM study_plans ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        id: 'p0',
        status: 'ended',
        scope: 'folders',
        deadline: '2026-12-17',
        minutes_per_day: 15,
        reminder_times: '["07:30"]',
        final_check: 1,
      },
      {
        id: 'p1',
        status: 'active',
        scope: 'folders',
        deadline: '2026-12-17',
        minutes_per_day: 15,
        reminder_times: '["07:30"]',
        final_check: 1,
      },
    ]);
    expect(db.prepare('SELECT plan_id, kind, folder_id FROM study_plan_targets').all()).toEqual([
      { plan_id: 'p1', kind: 'folder', folder_id: 'f1' },
    ]);
    expect(countRows(db, 'study_plan_cards')).toBe(0);
    expect(countRows(db, 'cards')).toBe(1);
    expect(countRows(db, 'folders')).toBe(1);
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 4,
    });
  });

  test('a plan lists each word once; its words go with it; removing a card row does not touch the plan', async () => {
    const db = await createTestDb();
    insertCard(db, 'c1');
    insertPlan(db, 'p1');
    const addWord = (id: string, cardId: string) =>
      db
        .prepare(
          `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
           VALUES (?, 'p1', ?, ?, ?)`,
        )
        .run(id, cardId, NOW, NOW);
    addWord('w1', 'c1');
    expect(() => addWord('w2', 'c1')).toThrow(/UNIQUE/);
    db.prepare('DELETE FROM cards WHERE id = ?').run('c1');
    expect(countRows(db, 'study_plan_cards')).toBe(1);
    db.prepare('DELETE FROM study_plans WHERE id = ?').run('p1');
    expect(countRows(db, 'study_plan_cards')).toBe(0);
  });
});

describe('learning journeys (C9): milestone columns', () => {
  test('existing whole-folder and fewer-words goals keep everything and are not journeys', async () => {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0012_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    insertCard(db, 'c2', 'f1');
    insertReviewState(db, 'c1', { reps: 3 });
    const plan = (id: string, language: string, scope: string, status = 'active') =>
      db
        .prepare(
          `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
             reminder_times, final_check, created_at, updated_at)
           VALUES (?, ?, ?, ?, '2026-12-20', '2026-12-06', 10, '["07:30"]', 1, ?, ?)`,
        )
        .run(id, language, status, scope, NOW, NOW);
    plan('folders', 'ja', 'folders');
    plan('words', 'en', 'words');
    plan('old', 'ja', 'folders', 'ended');
    db.prepare(
      `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
       VALUES ('t1', 'folders', 'folder', 'f1', ?, ?)`,
    ).run(NOW, NOW);
    db.prepare(
      `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
       VALUES ('w1', 'words', 'c2', ?, ?)`,
    ).run(NOW, NOW);
    await upgradeTestDb(db, before);

    expect(
      db
        .prepare(
          `SELECT id, status, scope, deadline, started_on, minutes_per_day, reminder_times, final_check,
             milestone_on, estimated_on, finish_moved_from FROM study_plans ORDER BY id`,
        )
        .all(),
    ).toEqual(
      [
        ['folders', 'active', 'folders'],
        ['old', 'ended', 'folders'],
        ['words', 'active', 'words'],
      ].map(([id, status, scope]) => ({
        id,
        status,
        scope,
        deadline: '2026-12-20',
        started_on: '2026-12-06',
        minutes_per_day: 10,
        reminder_times: '["07:30"]',
        final_check: 1,
        milestone_on: null,
        estimated_on: null,
        finish_moved_from: null,
      })),
    );
    expect(db.prepare('SELECT plan_id, folder_id FROM study_plan_targets').all()).toEqual([
      { plan_id: 'folders', folder_id: 'f1' },
    ]);
    expect(db.prepare('SELECT plan_id, card_id FROM study_plan_cards').all()).toEqual([
      { plan_id: 'words', card_id: 'c2' },
    ]);
    expect(countRows(db, 'cards')).toBe(2);
    expect(db.prepare('SELECT reps FROM review_states WHERE card_id = ?').get('c1')).toEqual({
      reps: 3,
    });
  });
});

describe('adaptive goals (C9): deadline may be empty (0013 rebuilds study_plans), new_words_today (0014)', () => {
  /** Migrations up to and including 0014 (later ones are tested on their own). */
  const upTo0014 = () => readJournal().findIndex((e) => e.tag.startsWith('0015_'));
  /** A database at the last migration before 0013, filled like a phone in use. */
  async function populatedBefore0013() {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0013_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    insertCard(db, 'c2', 'f1', '切符');
    insertCard(db, 'c3', null, '駅');
    insertReviewState(db, 'c1', { reps: 4 });
    db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, state_before, due_before, stability, difficulty,
         scheduled_days, reviewed_at, created_at, updated_at)
       VALUES ('l1', 'c1', 3, 0, ?, 0, 0, 0, ?, ?, ?)`,
    ).run(NOW, NOW, NOW, NOW);
    const plan = db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, milestone_on, estimated_on, finish_moved_from, ended_at,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '2026-12-01', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // An ordinary goal, a journey (with a moved finish), a paused fewer-words goal (en), and
    // ended and cancelled history.
    plan.run(
      'ordinary',
      'ja',
      'active',
      'folders',
      '2026-12-20',
      30,
      '["07:30","21:00"]',
      1,
      null,
      null,
      null,
      null,
      NOW,
      NOW + 1,
    );
    plan.run(
      'paused',
      'en',
      'paused',
      'words',
      '2027-01-05',
      null,
      '[]',
      0,
      null,
      null,
      null,
      null,
      NOW,
      NOW,
    );
    plan.run(
      'journey-old',
      'ja',
      'ended',
      'words',
      '2026-11-30',
      10,
      '[]',
      0,
      '2026-11-20',
      '2026-11-25',
      '2026-11-28',
      NOW - 5,
      NOW,
      NOW,
    );
    plan.run(
      'cancelled',
      'en',
      'cancelled',
      'folders',
      '2026-11-10',
      5,
      '[]',
      0,
      null,
      null,
      null,
      NOW - 9,
      NOW,
      NOW,
    );
    for (const [id, planId, kind, folderId] of [
      ['t1', 'ordinary', 'folder', 'f1'],
      ['t2', 'paused', 'inbox', null],
      ['t3', 'journey-old', 'library', null],
    ]) {
      db.prepare(
        `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, planId, kind, folderId, NOW, NOW);
    }
    for (const [id, planId, cardId] of [
      ['w1', 'paused', 'c3'],
      ['w2', 'journey-old', 'c1'],
      ['w3', 'journey-old', 'c2'],
    ]) {
      db.prepare(
        `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(id, planId, cardId, NOW, NOW);
    }
    return { db, before };
  }
  const all = (db: DatabaseSync, sql: string) => db.prepare(sql).all();
  const PLANS = 'SELECT * FROM study_plans ORDER BY id';

  test('every plan keeps every value; the new column is empty', async () => {
    const { db, before } = await populatedBefore0013();
    const plans = all(db, PLANS);
    await upgradeTestDb(db, before, upTo0014());
    expect(all(db, PLANS)).toEqual(plans.map((p) => ({ ...p, new_words_today: null })));
  });

  test("targets, goal words, cards, progress and answers are untouched (the rebuild can't cascade)", async () => {
    const { db, before } = await populatedBefore0013();
    const tables = [
      'study_plan_targets',
      'study_plan_cards',
      'cards',
      'review_states',
      'review_logs',
      'folders',
    ];
    const rows = tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`));
    await upgradeTestDb(db, before, upTo0014());
    expect(tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`))).toEqual(rows);
  });

  test('targets and goal words still belong to their plans: deleting a plan removes them', async () => {
    const { db, before } = await populatedBefore0013();
    await upgradeTestDb(db, before, upTo0014());
    expect(all(db, 'PRAGMA foreign_key_check')).toEqual([]);
    for (const table of ['study_plan_targets', 'study_plan_cards']) {
      expect(all(db, `PRAGMA foreign_key_list(${table})`)).toEqual([
        expect.objectContaining({
          table: 'study_plans',
          from: 'plan_id',
          to: 'id',
          on_delete: 'CASCADE',
        }),
      ]);
    }
    db.prepare("DELETE FROM study_plans WHERE id = 'journey-old'").run();
    expect(all(db, "SELECT id FROM study_plan_targets WHERE plan_id = 'journey-old'")).toEqual([]);
    expect(all(db, "SELECT id FROM study_plan_cards WHERE plan_id = 'journey-old'")).toEqual([]);
    expect(countRows(db, 'cards')).toBe(3); // the words themselves stay
  });

  test('the indexes are back: one current plan per language, and the others', async () => {
    const { db, before } = await populatedBefore0013();
    const indexes = () =>
      all(
        db,
        "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
      );
    const beforeIndexes = indexes();
    await upgradeTestDb(db, before, upTo0014());
    expect(indexes()).toEqual(beforeIndexes);
    expect(() =>
      db
        .prepare(
          `INSERT INTO study_plans (id, language, status, deadline, started_on, created_at, updated_at)
           VALUES ('second', 'ja', 'active', '2026-12-30', '2026-12-06', ?, ?)`,
        )
        .run(NOW, NOW),
    ).toThrow(/UNIQUE/);
  });

  test('the checks still hold: language, status and minutes', async () => {
    const { db, before } = await populatedBefore0013();
    await upgradeTestDb(db, before, upTo0014());
    const insert = (language: string, status: string, minutes: number | null) =>
      db
        .prepare(
          `INSERT INTO study_plans (id, language, status, deadline, started_on, minutes_per_day, created_at, updated_at)
           VALUES ('bad', ?, ?, '2026-12-30', '2026-12-06', ?, ?, ?)`,
        )
        .run(language, status, minutes, NOW, NOW);
    expect(() => insert('fr', 'ended', 10)).toThrow(/CHECK/);
    expect(() => insert('ja', 'done', 10)).toThrow(/CHECK/);
    expect(() => insert('ja', 'ended', 0)).toThrow(/CHECK/);
  });

  test('the table matches a fresh install exactly (columns, checks, defaults)', async () => {
    const { db, before } = await populatedBefore0013();
    await upgradeTestDb(db, before, upTo0014());
    const fresh = await createTestDb(upTo0014());
    const shape = (d: DatabaseSync) => ({
      columns: d.prepare('PRAGMA table_info(study_plans)').all(),
      sql: d.prepare("SELECT sql FROM sqlite_master WHERE name = 'study_plans'").get(),
    });
    expect(shape(db)).toEqual(shape(fresh));
  });

  test('a plan can now have no deadline (an adaptive goal with no estimate yet)', async () => {
    const db = await createTestDb();
    db.prepare(
      `INSERT INTO study_plans (id, language, status, deadline, started_on, milestone_on, new_words_today, created_at, updated_at)
       VALUES ('adaptive', 'ja', 'active', NULL, '2026-12-06', '2026-12-20', 12, ?, ?)`,
    ).run(NOW, NOW);
    expect(db.prepare('SELECT deadline, new_words_today FROM study_plans').get()).toEqual({
      deadline: null,
      new_words_today: 12,
    });
  });
});

describe('goal completion (0015 allows "completed" in study_plans, 0016 adds memory milestones)', () => {
  /** A phone in use just before 0015: every kind of plan, with targets, words and progress. */
  async function populatedBefore0015() {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0015_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    insertCard(db, 'c2', 'f1', '切符');
    insertCard(db, 'c3', null, '改札');
    db.prepare(
      `INSERT INTO review_states (card_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, updated_at)
       VALUES ('c1', ?, 30.5, 4.2, 30, 0, 6, 1, 2, ?, ?)`,
    ).run(NOW + 30 * 86_400_000, NOW, NOW);
    db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, state_before, due_before, stability, difficulty, scheduled_days, reviewed_at, created_at, updated_at)
       VALUES ('l1', 'c1', 3, 2, ?, 30.5, 4.2, 30, ?, ?, ?)`,
    ).run(NOW - 86_400_000, NOW, NOW, NOW);
    const plan = db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, milestone_on, estimated_on, finish_moved_from, new_words_today,
         ended_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '2026-12-01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.run(
      'ordinary',
      'ja',
      'active',
      'folders',
      '2026-12-20',
      15,
      '["07:30"]',
      1,
      null,
      null,
      null,
      null,
      null,
      NOW,
      NOW + 1,
    );
    plan.run(
      'adaptive',
      'en',
      'paused',
      'words',
      null,
      10,
      '[]',
      0,
      '2026-12-10',
      '2026-12-05',
      '2026-12-30',
      7,
      null,
      NOW,
      NOW,
    );
    plan.run(
      'ended',
      'ja',
      'ended',
      'words',
      '2026-11-30',
      10,
      '[]',
      0,
      null,
      null,
      null,
      null,
      NOW - 5,
      NOW,
      NOW,
    );
    plan.run(
      'cancelled',
      'en',
      'cancelled',
      'folders',
      '2026-11-10',
      null,
      '[]',
      0,
      null,
      null,
      null,
      null,
      NOW - 9,
      NOW,
      NOW,
    );
    for (const [id, planId, kind, folderId] of [
      ['t1', 'ordinary', 'folder', 'f1'],
      ['t2', 'adaptive', 'inbox', null],
      ['t3', 'ended', 'library', null],
    ]) {
      db.prepare(
        `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, planId, kind, folderId, NOW, NOW);
    }
    for (const [id, planId, cardId] of [
      ['w1', 'adaptive', 'c3'],
      ['w2', 'ended', 'c1'],
      ['w3', 'ended', 'c2'],
    ]) {
      db.prepare(
        `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(id, planId, cardId, NOW, NOW);
    }
    return { db, before };
  }
  const all = (db: DatabaseSync, sql: string) => db.prepare(sql).all();
  const PLANS = 'SELECT * FROM study_plans ORDER BY id';

  test('every plan keeps every value; no milestone reached or celebrated yet', async () => {
    const { db, before } = await populatedBefore0015();
    const plans = all(db, PLANS);
    expect(plans).toHaveLength(4);
    await upgradeTestDb(db, before);
    expect(all(db, PLANS)).toEqual(
      // Later, 0018 marks the adaptive one (a chosen day and minutes) with the 0017 flag, 0019
      // gives every goal the default target (90%), and 0020 no new-word rule (they keep theirs).
      plans.map((p) => ({
        ...p,
        memory_milestone: 0,
        celebrated_milestone: 0,
        adaptive: p.id === 'adaptive' ? 1 : 0,
        coverage_target: 90,
        new_word_rule: null,
        all_words: 0, // 0021 later: not an all-word goal
      })),
    );
  });

  test("targets, goal words, cards, progress and answers are untouched (the rebuild can't cascade)", async () => {
    const { db, before } = await populatedBefore0015();
    const tables = [
      'study_plan_targets',
      'study_plan_cards',
      'cards',
      'review_states',
      'review_logs',
      'folders',
    ];
    const rows = tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`));
    expect(rows.every((r) => r.length > 0)).toBe(true);
    await upgradeTestDb(db, before);
    expect(tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`))).toEqual(rows);
  });

  test('targets and goal words still belong to their plans: deleting a plan removes only them', async () => {
    const { db, before } = await populatedBefore0015();
    await upgradeTestDb(db, before);
    expect(all(db, 'PRAGMA foreign_key_check')).toEqual([]);
    for (const table of ['study_plan_targets', 'study_plan_cards']) {
      expect(all(db, `PRAGMA foreign_key_list(${table})`)).toEqual([
        expect.objectContaining({
          table: 'study_plans',
          from: 'plan_id',
          to: 'id',
          on_delete: 'CASCADE',
        }),
      ]);
    }
    db.prepare("DELETE FROM study_plans WHERE id = 'ended'").run();
    expect(all(db, "SELECT id FROM study_plan_targets WHERE plan_id = 'ended'")).toEqual([]);
    expect(all(db, "SELECT id FROM study_plan_cards WHERE plan_id = 'ended'")).toEqual([]);
    expect(all(db, 'SELECT id FROM study_plan_targets ORDER BY id')).toEqual([
      { id: 't1' },
      { id: 't2' },
    ]);
    expect(countRows(db, 'cards')).toBe(3);
    expect(countRows(db, 'review_logs')).toBe(1);
  });

  test('the indexes are the same; still one current (active or paused) plan per language', async () => {
    const { db, before } = await populatedBefore0015();
    const indexes = () =>
      all(
        db,
        "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
      );
    const beforeIndexes = indexes();
    await upgradeTestDb(db, before);
    expect(indexes()).toEqual(beforeIndexes);
    const insert = (id: string, status: string) =>
      db
        .prepare(
          `INSERT INTO study_plans (id, language, status, deadline, started_on, created_at, updated_at)
           VALUES (?, 'ja', ?, '2026-12-30', '2026-12-06', ?, ?)`,
        )
        .run(id, status, NOW, NOW);
    expect(() => insert('second', 'active')).toThrow(/UNIQUE/);
    // A completed plan is not current: it never blocks a new goal.
    db.prepare("UPDATE study_plans SET status = 'completed' WHERE id = 'ordinary'").run();
    expect(() => insert('next', 'active')).not.toThrow();
    expect(() => insert('done-too', 'completed')).not.toThrow();
  });

  test('"completed" is allowed; unknown statuses, languages and minutes are still refused', async () => {
    const { db, before } = await populatedBefore0015();
    const insert = (id: string, language: string, status: string, minutes: number | null) =>
      db
        .prepare(
          `INSERT INTO study_plans (id, language, status, deadline, started_on, minutes_per_day, created_at, updated_at)
           VALUES (?, ?, ?, '2026-12-30', '2026-12-06', ?, ?, ?)`,
        )
        .run(id, language, status, minutes, NOW, NOW);
    expect(() => insert('early', 'ja', 'completed', 10)).toThrow(/CHECK/); // not before 0015
    await upgradeTestDb(db, before);
    expect(() => insert('done', 'ja', 'completed', 10)).not.toThrow();
    expect(() => insert('bad1', 'ja', 'done', 10)).toThrow(/CHECK/);
    expect(() => insert('bad2', 'fr', 'ended', 10)).toThrow(/CHECK/);
    expect(() => insert('bad3', 'en', 'ended', 0)).toThrow(/CHECK/);
  });

  test('the table matches a fresh install exactly (columns, checks, defaults)', async () => {
    const { db, before } = await populatedBefore0015();
    await upgradeTestDb(db, before);
    const fresh = await createTestDb();
    const shape = (d: DatabaseSync) => ({
      columns: d.prepare('PRAGMA table_info(study_plans)').all(),
      sql: d.prepare("SELECT sql FROM sqlite_master WHERE name = 'study_plans'").get(),
    });
    expect(shape(db)).toEqual(shape(fresh));
  });
});

describe('"At my own pace" (0017 adds study_plans.adaptive, 0018 marks earlier adaptive goals)', () => {
  /** A phone in use just before 0017: every kind of plan, with targets, words and progress. */
  async function populatedBefore0017() {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0017_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    insertCard(db, 'c2', 'f1', '切符');
    db.prepare(
      `INSERT INTO review_states (card_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, updated_at)
       VALUES ('c1', ?, 30.5, 4.2, 30, 0, 6, 1, 2, ?, ?)`,
    ).run(NOW + 30 * 86_400_000, NOW, NOW);
    insertReviewState(db, 'c2');
    db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, state_before, due_before, stability, difficulty, scheduled_days, reviewed_at, created_at, updated_at)
       VALUES ('l1', 'c1', 3, 2, ?, 30.5, 4.2, 30, ?, ?, ?)`,
    ).run(NOW - 86_400_000, NOW, NOW, NOW);
    const plan = db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, milestone_on, estimated_on, finish_moved_from, new_words_today,
         memory_milestone, celebrated_milestone, ended_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '2026-12-01', ?, '[]', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // id, language, status, scope, deadline (estimate for adaptive), minutes, milestone,
    // estimated_on, moved_from, new today, memory, celebrated, ended_at
    const rows: (string | number | null)[][] = [
      ['ordinary', 'ja', 'active', 'folders', '2026-12-20', 15, null, null, null, null, 0, 0, null],
      [
        'journey',
        'en',
        'paused',
        'words',
        '2027-01-15',
        10,
        '2026-12-10',
        '2026-12-05',
        '2026-12-30',
        7,
        90,
        90,
        null,
      ],
      [
        'journey-no-estimate',
        'ja',
        'ended',
        'words',
        null,
        5,
        '2026-11-30',
        '2026-11-20',
        null,
        0,
        0,
        0,
        NOW - 9,
      ],
      [
        'completed',
        'en',
        'completed',
        'folders',
        '2026-11-30',
        null,
        null,
        null,
        null,
        null,
        100,
        100,
        NOW - 5,
      ],
      // Damaged rows the app never read as adaptive: a milestone without minutes, a bad day.
      [
        'no-minutes',
        'ja',
        'cancelled',
        'folders',
        '2026-11-10',
        null,
        '2026-11-01',
        null,
        null,
        null,
        0,
        0,
        NOW - 7,
      ],
      [
        'bad-day',
        'en',
        'cancelled',
        'folders',
        '2026-11-10',
        10,
        'someday',
        null,
        null,
        null,
        0,
        0,
        NOW - 8,
      ],
    ];
    for (const r of rows) plan.run(...r, NOW, NOW);
    for (const [id, planId, kind, folderId] of [
      ['t1', 'ordinary', 'folder', 'f1'],
      ['t2', 'journey', 'inbox', null],
      ['t3', 'journey-no-estimate', 'library', null],
    ]) {
      db.prepare(
        `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, planId, kind, folderId, NOW, NOW);
    }
    for (const [id, planId, cardId] of [
      ['w1', 'journey', 'c1'],
      ['w2', 'journey-no-estimate', 'c2'],
    ]) {
      db.prepare(
        `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(id, planId, cardId, NOW, NOW);
    }
    return { db, before };
  }
  const all = (db: DatabaseSync, sql: string) => db.prepare(sql).all();
  const PLANS = 'SELECT * FROM study_plans ORDER BY id';
  const ADAPTIVE = new Set(['journey', 'journey-no-estimate']);

  test('adaptive goals (a chosen day and minutes) are marked; every other value is kept', async () => {
    const { db, before } = await populatedBefore0017();
    const plans = all(db, PLANS) as Record<string, unknown>[];
    expect(plans).toHaveLength(6);
    await upgradeTestDb(db, before);
    expect(all(db, PLANS)).toEqual(
      // 0019 later gives every goal the default target (90%); 0020 no new-word rule.
      plans.map((p) => ({
        ...p,
        adaptive: ADAPTIVE.has(p.id as string) ? 1 : 0,
        coverage_target: 90,
        new_word_rule: null,
        all_words: 0, // 0021 later: not an all-word goal
      })),
    );
  });

  test('milestone dates and estimates are kept as they were; none is invented', async () => {
    const { db, before } = await populatedBefore0017();
    await upgradeTestDb(db, before);
    expect(
      all(db, 'SELECT id, milestone_on, deadline FROM study_plans WHERE adaptive = 1 ORDER BY id'),
    ).toEqual([
      { id: 'journey', milestone_on: '2026-12-10', deadline: '2027-01-15' },
      { id: 'journey-no-estimate', milestone_on: '2026-11-30', deadline: null },
    ]);
  });

  test('targets, goal words, cards, progress and answers are untouched', async () => {
    const { db, before } = await populatedBefore0017();
    const tables = [
      'study_plan_targets',
      'study_plan_cards',
      'cards',
      'review_states',
      'review_logs',
      'folders',
    ];
    const rows = tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`));
    expect(rows.every((r) => r.length > 0)).toBe(true);
    await upgradeTestDb(db, before);
    expect(tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`))).toEqual(rows);
    expect(all(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });

  test('a new plan is ordinary unless marked; an own-pace plan needs no date at all', async () => {
    const { db, before } = await populatedBefore0017();
    await upgradeTestDb(db, before);
    db.prepare(
      `INSERT INTO study_plans (id, language, status, deadline, started_on, created_at, updated_at)
       VALUES ('new', 'en', 'cancelled', '2026-12-30', '2026-12-06', ?, ?)`,
    ).run(NOW, NOW);
    expect(all(db, "SELECT adaptive FROM study_plans WHERE id = 'new'")).toEqual([{ adaptive: 0 }]);
    db.prepare("DELETE FROM study_plans WHERE id = 'new'").run();
    db.prepare(
      `INSERT INTO study_plans (id, language, status, started_on, minutes_per_day, adaptive, created_at, updated_at)
       VALUES ('own', 'ja', 'cancelled', '2026-12-06', 10, 1, ?, ?)`,
    ).run(NOW, NOW);
    expect(
      all(db, "SELECT deadline, milestone_on, adaptive FROM study_plans WHERE id = 'own'"),
    ).toEqual([{ deadline: null, milestone_on: null, adaptive: 1 }]);
  });

  test('the indexes are the same; still one current plan per language', async () => {
    const { db, before } = await populatedBefore0017();
    const indexes = () =>
      all(
        db,
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
      );
    const beforeIndexes = indexes();
    await upgradeTestDb(db, before);
    expect(indexes()).toEqual(beforeIndexes);
    expect(() =>
      db
        .prepare(
          `INSERT INTO study_plans (id, language, status, started_on, minutes_per_day, adaptive, created_at, updated_at)
           VALUES ('second', 'ja', 'active', '2026-12-06', 10, 1, ?, ?)`,
        )
        .run(NOW, NOW),
    ).toThrow(/UNIQUE/);
  });
});

describe('memorization target (0019 adds study_plans.coverage_target)', () => {
  /** A phone in use just before 0019: goals of every kind, with their words and progress. */
  async function populatedBefore0019() {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0019_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    db.prepare(
      `INSERT INTO review_states (card_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, updated_at)
       VALUES ('c1', ?, 30.5, 4.2, 30, 0, 6, 1, 2, ?, ?)`,
    ).run(NOW + 30 * 86_400_000, NOW, NOW);
    const plan = db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, adaptive, milestone_on, memory_milestone, celebrated_milestone,
         ended_at, created_at, updated_at)
       VALUES (?, ?, ?, 'folders', ?, '2026-12-01', ?, '["07:30"]', 1, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.run('ordinary', 'ja', 'active', '2026-12-20', 15, 0, null, 90, 90, null, NOW, NOW);
    plan.run('own-pace', 'en', 'paused', null, 10, 1, null, 0, 0, null, NOW, NOW);
    plan.run('done', 'ja', 'completed', '2026-11-30', 20, 0, null, 100, 100, NOW, NOW, NOW);
    return { db, before };
  }
  const all = (db: DatabaseSync, sql: string) => db.prepare(sql).all();

  test('every goal aims at 90% (the default) and keeps every other value', async () => {
    const { db, before } = await populatedBefore0019();
    const plans = all(db, 'SELECT * FROM study_plans ORDER BY id') as Record<string, unknown>[];
    expect(plans).toHaveLength(3);
    await upgradeTestDb(db, before);
    expect(all(db, 'SELECT * FROM study_plans ORDER BY id')).toEqual(
      // 0020 later: no new-word rule (each keeps the one it had).
      plans.map((p) => ({ ...p, coverage_target: 90, new_word_rule: null, all_words: 0 })),
    );
  });

  test('cards, progress and answers are untouched', async () => {
    const { db, before } = await populatedBefore0019();
    const read = () => [all(db, 'SELECT * FROM cards'), all(db, 'SELECT * FROM review_states')];
    const was = read();
    await upgradeTestDb(db, before);
    expect(read()).toEqual(was);
  });
});

describe('new-word rule (0020 adds study_plans.new_word_rule)', () => {
  /** A phone in use just before 0020: goals of every kind, with their words and progress. */
  async function populatedBefore0020() {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0020_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    db.prepare(
      `INSERT INTO review_states (card_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, updated_at)
       VALUES ('c1', ?, 30.5, 4.2, 30, 0, 6, 1, 2, ?, ?)`,
    ).run(NOW + 30 * 86_400_000, NOW, NOW);
    db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, state_before, due_before, stability, difficulty, scheduled_days, reviewed_at, created_at, updated_at)
       VALUES ('l1', 'c1', 3, 2, ?, 30.5, 4.2, 30, ?, ?, ?)`,
    ).run(NOW - 86_400_000, NOW, NOW, NOW);
    const plan = db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, adaptive, milestone_on, estimated_on, new_words_today,
         memory_milestone, celebrated_milestone, coverage_target, ended_at, created_at, updated_at)
       VALUES (?, ?, ?, 'folders', ?, '2026-12-01', ?, '["07:30"]', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.run(
      'ordinary',
      'ja',
      'active',
      '2026-12-20',
      15,
      0,
      null,
      null,
      null,
      0,
      0,
      95,
      null,
      NOW,
      NOW,
    );
    plan.run(
      'journey',
      'en',
      'paused',
      '2027-01-10',
      10,
      1,
      '2026-12-24',
      '2026-12-08',
      4,
      90,
      90,
      90,
      null,
      NOW,
      NOW,
    );
    plan.run(
      'done',
      'ja',
      'completed',
      '2026-11-30',
      20,
      0,
      null,
      null,
      null,
      100,
      100,
      100,
      NOW,
      NOW,
      NOW,
    );
    db.prepare(
      `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
       VALUES ('t1', 'ordinary', 'folder', 'f1', ?, ?)`,
    ).run(NOW, NOW);
    db.prepare(
      `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
       VALUES ('w1', 'journey', 'c1', ?, ?)`,
    ).run(NOW, NOW);
    return { db, before };
  }
  const all = (db: DatabaseSync, sql: string) => db.prepare(sql).all();

  test('no goal gets a rule (each keeps the one it had); every other value is kept', async () => {
    const { db, before } = await populatedBefore0020();
    const plans = all(db, 'SELECT * FROM study_plans ORDER BY id') as Record<string, unknown>[];
    expect(plans).toHaveLength(3);
    await upgradeTestDb(db, before);
    expect(all(db, 'SELECT * FROM study_plans ORDER BY id')).toEqual(
      plans.map((p) => ({ ...p, new_word_rule: null, all_words: 0 })),
    );
  });

  test('vocabulary, folders, progress, answer history, goal places and goal words are untouched', async () => {
    const { db, before } = await populatedBefore0020();
    const tables = [
      'folders',
      'cards',
      'review_states',
      'review_logs',
      'study_plan_targets',
      'study_plan_cards',
    ];
    const read = () => tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`));
    const was = read();
    expect(was.every((rows) => rows.length > 0)).toBe(true);
    await upgradeTestDb(db, before);
    expect(read()).toEqual(was);
    expect(all(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });

  test('an upgraded phone and a fresh install end with the same study_plans table', async () => {
    const { db: upgraded, before } = await populatedBefore0020();
    await upgradeTestDb(upgraded, before);
    const fresh = await createTestDb();
    const columns = (db: DatabaseSync) => all(db, 'PRAGMA table_info(study_plans)');
    expect(columns(upgraded)).toEqual(columns(fresh));
    // Optional: a goal without a rule is allowed, and nothing is filled in by default.
    expect(columns(fresh)).toContainEqual(
      expect.objectContaining({
        name: 'new_word_rule',
        type: 'TEXT',
        notnull: 0,
        dflt_value: null,
      }),
    );
  });
});

describe('all-word goals (0021 adds study_plans.all_words)', () => {
  /** A phone in use just before 0021: goals of every kind and stage, with words and history. */
  async function populatedBefore0021() {
    const before = readJournal().findIndex((e) => e.tag.startsWith('0021_'));
    expect(before).toBeGreaterThan(0);
    const db = await createTestDb(before);
    insertFolder(db, 'f1');
    insertCard(db, 'c1', 'f1');
    insertCard(db, 'c2', 'f1');
    db.prepare(
      `INSERT INTO review_states (card_id, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, updated_at)
       VALUES ('c1', ?, 30.5, 4.2, 30, 0, 6, 1, 2, ?, ?)`,
    ).run(NOW + 30 * 86_400_000, NOW, NOW);
    const log = db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, state_before, due_before, stability, difficulty, scheduled_days, reviewed_at, created_at, updated_at)
       VALUES (?, 'c1', ?, ?, ?, ?, 4.2, ?, ?, ?, ?)`,
    );
    log.run('l1', 3, 0, NOW - 40 * 86_400_000, 2.3, 2, NOW - 40 * 86_400_000, NOW, NOW);
    log.run('l2', 3, 2, NOW - 30 * 86_400_000, 30.5, 30, NOW - 30 * 86_400_000, NOW, NOW);
    const plan = db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, deadline, started_on, minutes_per_day,
         reminder_times, final_check, adaptive, milestone_on, estimated_on, new_words_today,
         memory_milestone, celebrated_milestone, coverage_target, new_word_rule, ended_at, created_at, updated_at)
       VALUES (?, ?, ?, 'folders', ?, '2026-12-01', ?, '["07:30"]', 0, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // An active deadline goal at 100% (every word on the same day), with its saved rule.
    plan.run(
      'deadline',
      'ja',
      'active',
      '2027-02-01',
      15,
      0,
      null,
      0,
      0,
      100,
      '{"kind":"by","lastNewDay":"2027-01-10"}',
      null,
      NOW,
      NOW,
    );
    // A paused own-pace goal at 95%, its 90% milestone reached and celebrated.
    plan.run(
      'paused',
      'en',
      'paused',
      null,
      20,
      1,
      null,
      90,
      90,
      95,
      '{"kind":"ownPace"}',
      null,
      NOW,
      NOW,
    );
    // A completed goal and an ended one.
    plan.run(
      'done',
      'ja',
      'completed',
      '2026-11-30',
      20,
      0,
      null,
      100,
      100,
      100,
      null,
      NOW,
      NOW,
      NOW,
    );
    plan.run('ended', 'ja', 'ended', '2026-11-15', 10, 0, null, 90, 0, 90, null, NOW, NOW, NOW);
    db.prepare(
      `INSERT INTO study_plan_targets (id, plan_id, kind, folder_id, created_at, updated_at)
       VALUES ('t1', 'deadline', 'folder', 'f1', ?, ?)`,
    ).run(NOW, NOW);
    db.prepare(
      `INSERT INTO study_plan_cards (id, plan_id, card_id, created_at, updated_at)
       VALUES ('w1', 'paused', 'c1', ?, ?)`,
    ).run(NOW, NOW);
    return { db, before };
  }
  const all = (db: DatabaseSync, sql: string) => db.prepare(sql).all();

  test('every goal saved before keeps its meaning (not all-word); every other value is kept', async () => {
    const { db, before } = await populatedBefore0021();
    const plans = all(db, 'SELECT * FROM study_plans ORDER BY id') as Record<string, unknown>[];
    expect(plans).toHaveLength(4);
    await upgradeTestDb(db, before);
    // Targets, milestones, celebrations, deadlines, rules and statuses as they were: no goal
    // becomes an all-word goal, none is completed or reopened by the upgrade.
    expect(all(db, 'SELECT * FROM study_plans ORDER BY id')).toEqual(
      plans.map((p) => ({ ...p, all_words: 0 })),
    );
  });

  test('vocabulary, folders, progress, answer history, goal places and goal words are untouched', async () => {
    const { db, before } = await populatedBefore0021();
    const tables = [
      'folders',
      'cards',
      'review_states',
      'review_logs',
      'study_plan_targets',
      'study_plan_cards',
    ];
    const read = () => tables.map((t) => all(db, `SELECT * FROM ${t} ORDER BY rowid`));
    const was = read();
    expect(was.every((rows) => rows.length > 0)).toBe(true);
    await upgradeTestDb(db, before);
    expect(read()).toEqual(was);
    expect(all(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });

  test('a goal saved after the upgrade is ordinary unless marked, and can be marked', async () => {
    const { db, before } = await populatedBefore0021();
    await upgradeTestDb(db, before);
    db.prepare(
      `INSERT INTO study_plans (id, language, status, scope, started_on, created_at, updated_at)
       VALUES ('new', 'en', 'ended', 'folders', '2026-12-10', ?, ?)`,
    ).run(NOW, NOW);
    expect(all(db, "SELECT all_words FROM study_plans WHERE id = 'new'")).toEqual([
      { all_words: 0 },
    ]);
    db.prepare("UPDATE study_plans SET all_words = 1 WHERE id = 'new'").run();
    expect(all(db, "SELECT all_words FROM study_plans WHERE id = 'new'")).toEqual([
      { all_words: 1 },
    ]);
  });

  test('an upgraded phone and a fresh install end with the same study_plans table', async () => {
    const { db: upgraded, before } = await populatedBefore0021();
    await upgradeTestDb(upgraded, before);
    const fresh = await createTestDb();
    const columns = (db: DatabaseSync) => all(db, 'PRAGMA table_info(study_plans)');
    expect(columns(upgraded)).toEqual(columns(fresh));
    expect(columns(fresh)).toContainEqual(
      expect.objectContaining({
        name: 'all_words',
        type: 'INTEGER',
        notnull: 1,
        dflt_value: 'false',
      }),
    );
    const indexes = (db: DatabaseSync) => all(db, "PRAGMA index_list('study_plans')");
    expect(indexes(upgraded)).toEqual(indexes(fresh));
  });
});
