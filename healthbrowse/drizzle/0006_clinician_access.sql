CREATE TABLE IF NOT EXISTS `hb_clinician_access` (
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`email` text NOT NULL,
	`full_name` text DEFAULT '' NOT NULL,
	`authority` text DEFAULT '' NOT NULL,
	`registration` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`reviewer_id` text,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`issuer`, `user_id`)
);
