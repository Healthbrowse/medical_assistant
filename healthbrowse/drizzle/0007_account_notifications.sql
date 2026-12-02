CREATE TABLE `hb_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`event_key` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` text NOT NULL,
	`seen` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hb_notice_event` ON `hb_notifications` (`issuer`,`user_id`,`event_key`);--> statement-breakpoint
CREATE INDEX `hb_notice_owner` ON `hb_notifications` (`issuer`,`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `hb_push_devices` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`origin` text NOT NULL,
	`auth` text NOT NULL,
	`p256dh` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `hb_push_owner` ON `hb_push_devices` (`issuer`,`user_id`);--> statement-breakpoint
CREATE TABLE `hb_push_keys` (
	`origin` text PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL
);
