CREATE TABLE `study_plan_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`card_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `study_plan_cards_plan_card_idx` ON `study_plan_cards` (`plan_id`,`card_id`);--> statement-breakpoint
ALTER TABLE `study_plans` ADD `scope` text DEFAULT 'folders' NOT NULL;