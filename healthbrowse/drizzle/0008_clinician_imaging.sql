CREATE TABLE `hb_desk_agreements` (
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`version` text NOT NULL,
	`accepted_at` text NOT NULL,
	PRIMARY KEY(`issuer`, `user_id`, `version`)
);
--> statement-breakpoint
CREATE TABLE `hb_imaging_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`revision` integer NOT NULL,
	`status` text NOT NULL,
	`credential_ref` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `hb_license_chunks` (
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`revision` integer NOT NULL,
	`part` integer NOT NULL,
	`mime` text NOT NULL,
	`iv` text NOT NULL,
	`ciphertext` text NOT NULL,
	PRIMARY KEY(`issuer`, `user_id`, `revision`, `part`)
);
