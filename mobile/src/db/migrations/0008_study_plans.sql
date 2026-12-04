CREATE TABLE `study_plan_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`kind` text NOT NULL,
	`folder_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "study_plan_targets_kind_check" CHECK("study_plan_targets"."kind" IN ('library', 'inbox', 'folder')),
	CONSTRAINT "study_plan_targets_folder_check" CHECK(("study_plan_targets"."kind" = 'folder') = ("study_plan_targets"."folder_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `study_plan_targets_plan_id_idx` ON `study_plan_targets` (`plan_id`);--> statement-breakpoint
CREATE TABLE `study_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`language` text NOT NULL,
	`status` text NOT NULL,
	`deadline` text NOT NULL,
	`started_on` text NOT NULL,
	`minutes_per_day` integer,
	`reminder_times` text DEFAULT '[]' NOT NULL,
	`final_check` integer DEFAULT false NOT NULL,
	`ended_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "study_plans_language_check" CHECK("study_plans"."language" IN ('ja', 'en')),
	CONSTRAINT "study_plans_status_check" CHECK("study_plans"."status" IN ('active', 'paused', 'ended', 'cancelled')),
	CONSTRAINT "study_plans_minutes_check" CHECK("study_plans"."minutes_per_day" IS NULL OR "study_plans"."minutes_per_day" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `study_plans_current_idx` ON `study_plans` (`language`) WHERE "study_plans"."status" IN ('active', 'paused');