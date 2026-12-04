// Drizzle table definitions for the local SQLite database.
// After changing this file, run `pnpm db:generate` to create a migration.
//
// Sync-ready conventions (see docs/development-plan.md §3):
// - IDs are UUIDs generated on the device: use newId() from './ids' when inserting.
//   (This file must stay free of React Native imports: drizzle-kit loads it in Node.)
// - Every synced row has createdAt / updatedAt; Drizzle sets them automatically.
// - Deletes are soft: set deletedAt instead of removing the row.
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

/** `sentence` is in the language being learned; `translation` in the learner's own language. */
/** `reading`: the sentence in kana (Japanese, from AI), for romaji. Optional. */
export type CardExample = { sentence: string; translation: string; reading?: string };

/** The language a learner studies (Task 2B): each card and folder belongs to one. */
export const LEARNING_LANGUAGES = ['ja', 'en'] as const;
export type LearningLanguage = (typeof LEARNING_LANGUAGES)[number];
// For CHECK constraints: adding a code above and running `pnpm db:generate` writes the migration.
const learningLanguageList = sql.raw(LEARNING_LANGUAGES.map((code) => `'${code}'`).join(', '));

const id = () => text('id').primaryKey();

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date()),
};

const deletedAt = integer('deleted_at', { mode: 'timestamp_ms' });

// Small key-value store for device-local app settings (e.g. UI language).
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// Nested folders: each folder points to its parent (null = root level).
// The Inbox is NOT a folder: it is every card whose folderId is null.
export const folders = sqliteTable(
  'folders',
  {
    id: id(),
    parentId: text('parent_id').references((): AnySQLiteColumn => folders.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    // Each learning language has its own library (folders and cards).
    language: text('language', { enum: LEARNING_LANGUAGES })
      .$type<LearningLanguage>()
      .notNull()
      .default('ja'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
    deletedAt,
  },
  (t) => [
    index('folders_parent_id_idx').on(t.parentId),
    check('folders_language_check', sql`${t.language} IN (${learningLanguageList})`),
  ],
);

export type CardSource = 'manual' | 'ai_text' | 'ai_image';

export const cards = sqliteTable(
  'cards',
  {
    id: id(),
    // null = Inbox. If a folder row is ever hard-deleted, its cards fall back to the Inbox.
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    term: text('term').notNull(),
    language: text('language', { enum: LEARNING_LANGUAGES })
      .$type<LearningLanguage>()
      .notNull()
      .default('ja'),
    reading: text('reading'),
    meaning: text('meaning'),
    examples: text('examples', { mode: 'json' }).$type<CardExample[]>().notNull().default([]),
    nuance: text('nuance'),
    notes: text('notes'),
    // Relative to the app's document directory (absolute iOS paths change between updates).
    imagePath: text('image_path'),
    source: text('source', { enum: ['manual', 'ai_text', 'ai_image'] })
      .$type<CardSource>()
      .notNull()
      .default('manual'),
    // Normalized term for search and duplicate detection (filled by the card repository).
    termNormalized: text('term_normalized').notNull(),
    // The learner's order inside a folder or the Inbox: lower comes first. A drop puts a card
    // halfway between its neighbours, so usually only that row changes. Cards that were never
    // reordered share 0 and show newest first. Display only: study order ignores it.
    position: real('position').notNull().default(0),
    ...timestamps,
    deletedAt,
  },
  (t) => [
    index('cards_folder_id_idx').on(t.folderId),
    index('cards_term_normalized_idx').on(t.termNormalized),
    // Enforced in the DB too, not only in TypeScript (data will also arrive via sync).
    check('cards_source_check', sql`${t.source} IN ('manual', 'ai_text', 'ai_image')`),
    check('cards_language_check', sql`${t.language} IN (${learningLanguageList})`),
  ],
);

// FSRS scheduling state, one row per card. Kept apart from card content so moving or
// editing a card never touches learning progress. Columns mirror ts-fsrs's Card type.
export const reviewStates = sqliteTable(
  'review_states',
  {
    cardId: text('card_id')
      .primaryKey()
      .references(() => cards.id, { onDelete: 'cascade' }),
    due: integer('due', { mode: 'timestamp_ms' }).notNull(),
    stability: real('stability').notNull().default(0),
    difficulty: real('difficulty').notNull().default(0),
    scheduledDays: integer('scheduled_days').notNull().default(0),
    learningSteps: integer('learning_steps').notNull().default(0),
    reps: integer('reps').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    // ts-fsrs State: 0 New, 1 Learning, 2 Review, 3 Relearning.
    state: integer('state').notNull().default(0),
    lastReview: integer('last_review', { mode: 'timestamp_ms' }),
    updatedAt: timestamps.updatedAt,
  },
  (t) => [
    index('review_states_due_idx').on(t.due),
    check('review_states_state_check', sql`${t.state} BETWEEN 0 AND 3`),
  ],
);

// Every answer in Study, append-only: how often a card was tried, statistics, and later
// tuning FSRS to the learner. Rows are never edited; safe to sync.
export const reviewLogs = sqliteTable(
  'review_logs',
  {
    id: id(),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    // ts-fsrs Rating: 1 Again, 2 Hard, 3 Good, 4 Easy.
    rating: integer('rating').notNull(),
    // The card's state and due date before this answer (0 New … 3 Relearning).
    stateBefore: integer('state_before').notNull(),
    dueBefore: integer('due_before', { mode: 'timestamp_ms' }).notNull(),
    // Memory values after this answer.
    stability: real('stability').notNull(),
    difficulty: real('difficulty').notNull(),
    scheduledDays: integer('scheduled_days').notNull(),
    reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }).notNull(),
    ...timestamps,
  },
  (t) => [
    index('review_logs_card_id_idx').on(t.cardId),
    index('review_logs_reviewed_at_idx').on(t.reviewedAt),
    check('review_logs_rating_check', sql`${t.rating} BETWEEN 1 AND 4`),
    check('review_logs_state_before_check', sql`${t.stateBefore} BETWEEN 0 AND 3`),
  ],
);

// Where a study session stopped, so it can resume after an interruption (answers themselves
// are saved in review_states / review_logs on tap). A row is written from the first answer.
export const studySessions = sqliteTable(
  'study_sessions',
  {
    id: id(),
    language: text('language', { enum: LEARNING_LANGUAGES }).notNull(),
    // What it studies: the whole library, or one folder (folder_id null = the Inbox).
    // No foreign key: deleting the folder must not change or delete the session.
    scope: text('scope', { enum: ['library', 'folder'] }).notNull(),
    folderId: text('folder_id'),
    // 'due' = today's cards; 'all' = practice every card.
    mode: text('mode', { enum: ['due', 'all'] }).notNull(),
    // The session's queue of card ids (a card answered "Again" appears again) and the
    // index of the next card to show.
    cardIds: text('card_ids', { mode: 'json' }).$type<string[]>().notNull(),
    position: integer('position').notNull(),
    // null = no time limit.
    timeLimitSec: integer('time_limit_sec'),
    // Time spent in the session while the app was open.
    elapsedMs: integer('elapsed_ms').notNull(),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
    // null while it can still be resumed.
    endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
    updatedAt: timestamps.updatedAt,
  },
  (t) => [
    index('study_sessions_ended_at_idx').on(t.endedAt),
    check('study_sessions_language_check', sql`${t.language} IN (${learningLanguageList})`),
    check('study_sessions_scope_check', sql`${t.scope} IN ('library', 'folder')`),
    check('study_sessions_mode_check', sql`${t.mode} IN ('due', 'all')`),
    check('study_sessions_position_check', sql`${t.position} >= 0`),
  ],
);
