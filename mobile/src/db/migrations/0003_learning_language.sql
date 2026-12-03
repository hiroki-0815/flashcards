-- Edited by hand (never run on a device): drizzle-kit copied a `language` column the old
-- tables don't have; existing rows get 'ja' instead.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`folder_id` text,
	`term` text NOT NULL,
	`language` text DEFAULT 'ja' NOT NULL,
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
	CONSTRAINT "cards_source_check" CHECK("__new_cards"."source" IN ('manual', 'ai_text', 'ai_image')),
	CONSTRAINT "cards_language_check" CHECK("__new_cards"."language" IN ('ja', 'en'))
);
--> statement-breakpoint
INSERT INTO `__new_cards`("id", "folder_id", "term", "language", "reading", "meaning", "examples", "nuance", "notes", "image_path", "source", "term_normalized", "created_at", "updated_at", "deleted_at") SELECT "id", "folder_id", "term", 'ja', "reading", "meaning", "examples", "nuance", "notes", "image_path", "source", "term_normalized", "created_at", "updated_at", "deleted_at" FROM `cards`;--> statement-breakpoint
DROP TABLE `cards`;--> statement-breakpoint
ALTER TABLE `__new_cards` RENAME TO `cards`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `cards_folder_id_idx` ON `cards` (`folder_id`);--> statement-breakpoint
CREATE INDEX `cards_term_normalized_idx` ON `cards` (`term_normalized`);--> statement-breakpoint
CREATE TABLE `__new_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`language` text DEFAULT 'ja' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "folders_language_check" CHECK("__new_folders"."language" IN ('ja', 'en'))
);
--> statement-breakpoint
INSERT INTO `__new_folders`("id", "parent_id", "name", "language", "sort_order", "created_at", "updated_at", "deleted_at") SELECT "id", "parent_id", "name", 'ja', "sort_order", "created_at", "updated_at", "deleted_at" FROM `folders`;--> statement-breakpoint
DROP TABLE `folders`;--> statement-breakpoint
ALTER TABLE `__new_folders` RENAME TO `folders`;--> statement-breakpoint
CREATE INDEX `folders_parent_id_idx` ON `folders` (`parent_id`);