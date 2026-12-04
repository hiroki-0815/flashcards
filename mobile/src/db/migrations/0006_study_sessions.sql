-- Hand-edited: IF NOT EXISTS, because a development phone already ran an earlier copy of
-- this migration (same SQL, different timestamp) and must not fail on it.
CREATE TABLE IF NOT EXISTS `study_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`language` text NOT NULL,
	`scope` text NOT NULL,
	`folder_id` text,
	`mode` text NOT NULL,
	`card_ids` text NOT NULL,
	`position` integer NOT NULL,
	`time_limit_sec` integer,
	`elapsed_ms` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT "study_sessions_language_check" CHECK("study_sessions"."language" IN ('ja', 'en')),
	CONSTRAINT "study_sessions_scope_check" CHECK("study_sessions"."scope" IN ('library', 'folder')),
	CONSTRAINT "study_sessions_mode_check" CHECK("study_sessions"."mode" IN ('due', 'all')),
	CONSTRAINT "study_sessions_position_check" CHECK("study_sessions"."position" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_sessions_ended_at_idx` ON `study_sessions` (`ended_at`);