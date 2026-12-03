CREATE TABLE `hb_license_limits` (
	`issuer` text NOT NULL,
	`user_id` text NOT NULL,
	`hour` integer NOT NULL,
	`requests` integer NOT NULL,
	PRIMARY KEY(`issuer`, `user_id`)
);
