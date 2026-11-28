CREATE TABLE `library` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`label` text,
	`caption` text,
	`prompt` text
);
--> statement-breakpoint
CREATE INDEX `library_created_at_id` ON `library` (`created_at`,`id`);