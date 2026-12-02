// Drizzle table definitions for the local SQLite database.
// After changing this file, run `npm run db:generate` to create a migration.
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Small key-value store for device-local app settings (e.g. UI language).
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
