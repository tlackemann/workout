-- Profiles. Hand-written on top of the drizzle-kit snapshot: this migration only ADDS (new tables,
-- new columns, copies). Nothing that holds existing data is dropped or rebuilt; `settings` and
-- `exercise_prefs` stay as they were. Runs with foreign keys off (see src/server/db/client.ts).
CREATE TABLE `profiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profiles_name_unique` ON `profiles` (`name`);
--> statement-breakpoint
-- Profile 1 owns everything logged before profiles existed.
INSERT INTO `profiles` (`id`, `name`, `created_at`)
VALUES (1, 'Tom', COALESCE((SELECT MIN(`created_at`) FROM `sessions`), CAST(strftime('%s', 'now') AS integer) * 1000));
--> statement-breakpoint
CREATE TABLE `gym_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `profile_settings` (
	`profile_id` integer PRIMARY KEY NOT NULL,
	`json` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profile_exercise_prefs` (
	`profile_id` integer NOT NULL,
	`exercise_id` text NOT NULL,
	`favorite` integer DEFAULT false NOT NULL,
	`banned` integer DEFAULT false NOT NULL,
	`start_load` real,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`profile_id`, `exercise_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `profile_exercise_prefs` (`profile_id`, `exercise_id`, `favorite`, `banned`, `start_load`, `updated_at`)
SELECT 1, `exercise_id`, `favorite`, `banned`, `start_load`, `updated_at` FROM `exercise_prefs`;
--> statement-breakpoint
-- DEFAULT 1 makes every existing row Tom's without rewriting it. The application always sets the column.
ALTER TABLE `sessions` ADD `profile_id` integer DEFAULT 1 NOT NULL REFERENCES `profiles`(`id`) ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX `sessions_profile_idx` ON `sessions` (`profile_id`,`status`);
--> statement-breakpoint
ALTER TABLE `stretch_sessions` ADD `profile_id` integer DEFAULT 1 NOT NULL REFERENCES `profiles`(`id`) ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX `stretch_sessions_profile_idx` ON `stretch_sessions` (`profile_id`,`status`);
