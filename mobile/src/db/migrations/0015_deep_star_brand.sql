PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_study_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`language` text NOT NULL,
	`status` text NOT NULL,
	`scope` text DEFAULT 'folders' NOT NULL,
	`deadline` text,
	`started_on` text NOT NULL,
	`minutes_per_day` integer,
	`reminder_times` text DEFAULT '[]' NOT NULL,
	`final_check` integer DEFAULT false NOT NULL,
	`milestone_on` text,
	`estimated_on` text,
	`finish_moved_from` text,
	`new_words_today` integer,
	`ended_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "study_plans_language_check" CHECK("__new_study_plans"."language" IN ('ja', 'en')),
	CONSTRAINT "study_plans_status_check" CHECK("__new_study_plans"."status" IN ('active', 'paused', 'ended', 'cancelled', 'completed')),
	CONSTRAINT "study_plans_minutes_check" CHECK("__new_study_plans"."minutes_per_day" IS NULL OR "__new_study_plans"."minutes_per_day" > 0)
);
--> statement-breakpoint
INSERT INTO `__new_study_plans`("id", "language", "status", "scope", "deadline", "started_on", "minutes_per_day", "reminder_times", "final_check", "milestone_on", "estimated_on", "finish_moved_from", "new_words_today", "ended_at", "created_at", "updated_at") SELECT "id", "language", "status", "scope", "deadline", "started_on", "minutes_per_day", "reminder_times", "final_check", "milestone_on", "estimated_on", "finish_moved_from", "new_words_today", "ended_at", "created_at", "updated_at" FROM `study_plans`;--> statement-breakpoint
DROP TABLE `study_plans`;--> statement-breakpoint
ALTER TABLE `__new_study_plans` RENAME TO `study_plans`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `study_plans_current_idx` ON `study_plans` (`language`) WHERE "study_plans"."status" IN ('active', 'paused');