ALTER TABLE `review_logs` ADD `session_id` text;--> statement-breakpoint
CREATE INDEX `review_logs_session_id_idx` ON `review_logs` (`session_id`);--> statement-breakpoint
ALTER TABLE `study_sessions` ADD `purpose` text DEFAULT 'study' NOT NULL;--> statement-breakpoint
ALTER TABLE `study_sessions` ADD `plan_id` text;