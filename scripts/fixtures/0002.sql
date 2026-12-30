CREATE TABLE `accessLog` (
	`id` text PRIMARY KEY NOT NULL,
	`wid` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`detail` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `access_log_workspace` ON `accessLog` (`wid`,`created`);--> statement-breakpoint
CREATE TABLE `discussions` (
	`id` text PRIMARY KEY NOT NULL,
	`wid` text NOT NULL,
	`pid` text NOT NULL,
	`rid` text DEFAULT '' NOT NULL,
	`parent` text DEFAULT '' NOT NULL,
	`uid` text NOT NULL,
	`author` text NOT NULL,
	`body` text NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`resolved` integer DEFAULT 0 NOT NULL,
	`mentions` text DEFAULT '[]' NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `discussion_page` ON `discussions` (`wid`,`pid`,`rid`);--> statement-breakpoint
ALTER TABLE `grants` ADD `email` text;--> statement-breakpoint
ALTER TABLE `grants` ADD `issuedBy` text;--> statement-breakpoint
ALTER TABLE `spaces` ADD `acl` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `spaces` ADD `accessVersion` integer DEFAULT 0 NOT NULL;