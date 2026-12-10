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
  uniqueIndex,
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
    // The study session it was given in (null for answers saved before sessions were
    // recorded here). No foreign key: history stays.
    sessionId: text('session_id'),
    ...timestamps,
  },
  (t) => [
    index('review_logs_card_id_idx').on(t.cardId),
    index('review_logs_session_id_idx').on(t.sessionId),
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
    // 'study' = a normal session; 'final-check' = a goal's one-pass check on its last day.
    purpose: text('purpose', { enum: ['study', 'final-check'] })
      .notNull()
      .default('study'),
    // The goal (study_plans.id) a final check belongs to. No foreign key: history stays.
    planId: text('plan_id'),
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

/**
 * A study plan's life (Phase 7B): one active or paused plan per learning language. 'completed'
 * (since migration 0015): every word reached "memory established" (goals/memory criteria).
 */
export const PLAN_STATUSES = ['active', 'paused', 'ended', 'cancelled', 'completed'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
const planStatusList = sql.raw(PLAN_STATUSES.map((s) => `'${s}'`).join(', '));

/**
 * What a plan covers: every word of its folders ('folders'), or only the words listed in
 * study_plan_cards ('words', a goal with fewer words than its folders hold).
 */
export const PLAN_SCOPES = ['folders', 'words'] as const;
export type PlanScope = (typeof PLAN_SCOPES)[number];

// A study goal ("the station folder by Dec 18"). Days are local calendar days as
// 'YYYY-MM-DD' text, so a time zone or clock change never moves them. The plan never changes
// cards or their progress; it only decides how many new cards a day and when to remind.
export const studyPlans = sqliteTable(
  'study_plans',
  {
    id: id(),
    language: text('language', { enum: LEARNING_LANGUAGES }).notNull(),
    status: text('status', { enum: PLAN_STATUSES }).notNull(),
    // Whole folders, or the listed words (study_plan_cards). Plans made before were 'folders'.
    // No CHECK: adding one would rebuild the table; the goal service checks the value.
    scope: text('scope', { enum: PLAN_SCOPES }).notNull().default('folders'),
    // The last day of an ordinary goal (included). An adaptive goal (milestone_on set) has
    // none: this holds its estimated day for starting every word, or null while none can be
    // worked out (nullable since migration 0013).
    deadline: text('deadline'),
    // The plan's first day: when it was set, changed or resumed.
    startedOn: text('started_on').notNull(),
    // Minutes a day the learner has; null = no limit given.
    minutesPerDay: integer('minutes_per_day'),
    // Reminder times as 'HH:MM', local time.
    reminderTimes: text('reminder_times', { mode: 'json' }).$type<string[]>().notNull().default([]),
    // A final check on the last day (one pass through every card of the goal).
    finalCheck: integer('final_check', { mode: 'boolean' }).notNull().default(false),
    // An adaptive goal (since 0017; earlier ones are marked by 0018): reviews first, new words
    // as room allows, no deadline (`deadline` holds the estimate). Needs minutes a day.
    adaptive: integer('adaptive', { mode: 'boolean' }).notNull().default(false),
    // An adaptive goal's step 1: the day the learner chose, which never moves; null for one
    // learned "at my own pace" from the start (no day chosen). Then `deadline` is the app's
    // estimated finish for every word, which moves with progress.
    milestoneOn: text('milestone_on'),
    // The day the journey's finish was last estimated (at most once a day).
    estimatedOn: text('estimated_on'),
    // The finish before the last move (to tell the learner once); null when not moved.
    finishMovedFrom: text('finish_moved_from'),
    // An adaptive goal's new words for the day `estimated_on` (in all, those already started
    // that day included): decided once a day, so it stays put across sessions and restarts.
    newWordsToday: integer('new_words_today'),
    // Memory milestones (since 0016): the highest share of the goal's words with "memory
    // established" reached so far (0, 90, 95 or 100 %; never goes down), and the highest one
    // celebrated (each is celebrated once). 100 = the goal was completed. Checked in code.
    memoryMilestone: integer('memory_milestone').notNull().default(0),
    // The share of the goal's words (%) whose memory the plan aims to establish (since 0019:
    // 90, 95 or 100; 90 for goals made before). What a deadline is judged on and the
    // outlook shows; not FSRS's desired recall (app_settings). Checked in code.
    coverageTarget: integer('coverage_target').notNull().default(90),
    // How a deadline goal saved since P3 starts its new words: the rule its deadline check
    // simulated ({"kind":"by","lastNewDay":"YYYY-MM-DD"} or {"kind":"ownPace"}), which Today
    // then runs (the same code as the forecast). Null: a deadline goal saved before (it keeps
    // its first-days spread, goalPlan.ts) or a flexible goal (own pace). Checked in code.
    newWordRule: text('new_word_rule', { mode: 'json' }).$type<
      { kind: 'ownPace' } | { kind: 'by'; lastNewDay: string }
    >(),
    // An all-word goal (since 0021, P4b): complete when every word has met the memorization
    // criteria at least once and at least 95% meet them on the same day; its 100% means that.
    // False for goals saved before: they keep their meaning (100% = every word memorized on the
    // same day) until the learner edits them. Not retroactive: completion is checked from now.
    allWords: integer('all_words', { mode: 'boolean' }).notNull().default(false),
    celebratedMilestone: integer('celebrated_milestone').notNull().default(0),
    // When the plan ended, was cancelled or was completed.
    endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
    ...timestamps,
  },
  (t) => [
    // At most one current (active or paused) plan per language.
    uniqueIndex('study_plans_current_idx')
      .on(t.language)
      .where(sql`${t.status} IN ('active', 'paused')`),
    check('study_plans_language_check', sql`${t.language} IN (${learningLanguageList})`),
    check('study_plans_status_check', sql`${t.status} IN (${planStatusList})`),
    check('study_plans_minutes_check', sql`${t.minutesPerDay} IS NULL OR ${t.minutesPerDay} > 0`),
  ],
);

// What a plan covers: the whole library, the Inbox, or a folder (with its subfolders).
// No foreign key to folders: deleting a folder must not change or delete the plan's history.
export const studyPlanTargets = sqliteTable(
  'study_plan_targets',
  {
    id: id(),
    planId: text('plan_id')
      .notNull()
      .references(() => studyPlans.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['library', 'inbox', 'folder'] }).notNull(),
    folderId: text('folder_id'),
    ...timestamps,
  },
  (t) => [
    index('study_plan_targets_plan_id_idx').on(t.planId),
    check('study_plan_targets_kind_check', sql`${t.kind} IN ('library', 'inbox', 'folder')`),
    // A folder target names its folder; the others name none.
    check(
      'study_plan_targets_folder_check',
      sql`(${t.kind} = 'folder') = (${t.folderId} IS NOT NULL)`,
    ),
  ],
);

// The words of a 'words' plan (a goal with fewer words than its folders hold). The plan keeps
// a word wherever it moves; a deleted card simply drops out (it is filtered when read). No
// foreign key to cards, like the targets: removing a card must never change plan history.
export const studyPlanCards = sqliteTable(
  'study_plan_cards',
  {
    id: id(),
    planId: text('plan_id')
      .notNull()
      .references(() => studyPlans.id, { onDelete: 'cascade' }),
    cardId: text('card_id').notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex('study_plan_cards_plan_card_idx').on(t.planId, t.cardId)],
);
