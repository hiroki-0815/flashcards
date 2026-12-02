PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`folder_id` text,
	`term` text NOT NULL,
	`reading` text,
	`meaning` text,
	`examples` text DEFAULT '[]' NOT NULL,
	`nuance` text,
	`notes` text,
	`image_path` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`term_normalized` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "cards_source_check" CHECK("__new_cards"."source" IN ('manual', 'ai_text', 'ai_image'))
);
--> statement-breakpoint
INSERT INTO `__new_cards`("id", "folder_id", "term", "reading", "meaning", "examples", "nuance", "notes", "image_path", "source", "term_normalized", "created_at", "updated_at", "deleted_at") SELECT "id", "folder_id", "term", "reading", "meaning", "examples", "nuance", "notes", "image_path", "source", "term_normalized", "created_at", "updated_at", "deleted_at" FROM `cards`;--> statement-breakpoint
DROP TABLE `cards`;--> statement-breakpoint
ALTER TABLE `__new_cards` RENAME TO `cards`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `cards_folder_id_idx` ON `cards` (`folder_id`);--> statement-breakpoint
CREATE INDEX `cards_term_normalized_idx` ON `cards` (`term_normalized`);--> statement-breakpoint
CREATE TABLE `__new_review_states` (
	`card_id` text PRIMARY KEY NOT NULL,
	`due` integer NOT NULL,
	`stability` real DEFAULT 0 NOT NULL,
	`difficulty` real DEFAULT 0 NOT NULL,
	`scheduled_days` integer DEFAULT 0 NOT NULL,
	`learning_steps` integer DEFAULT 0 NOT NULL,
	`reps` integer DEFAULT 0 NOT NULL,
	`lapses` integer DEFAULT 0 NOT NULL,
	`state` integer DEFAULT 0 NOT NULL,
	`last_review` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "review_states_state_check" CHECK("__new_review_states"."state" BETWEEN 0 AND 3)
);
--> statement-breakpoint
INSERT INTO `__new_review_states`("card_id", "due", "stability", "difficulty", "scheduled_days", "learning_steps", "reps", "lapses", "state", "last_review", "updated_at") SELECT "card_id", "due", "stability", "difficulty", "scheduled_days", "learning_steps", "reps", "lapses", "state", "last_review", "updated_at" FROM `review_states`;--> statement-breakpoint
DROP TABLE `review_states`;--> statement-breakpoint
ALTER TABLE `__new_review_states` RENAME TO `review_states`;--> statement-breakpoint
CREATE INDEX `review_states_due_idx` ON `review_states` (`due`);