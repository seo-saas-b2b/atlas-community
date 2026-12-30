CREATE TABLE `grants` (
	`hash` text PRIMARY KEY NOT NULL,
	`wid` text NOT NULL,
	`kind` text NOT NULL,
	`role` text NOT NULL,
	`pid` text,
	`expires` integer NOT NULL,
	`label` text
);
--> statement-breakpoint
CREATE TABLE `members` (
	`wid` text NOT NULL,
	`uid` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`wid`, `uid`)
);
--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`gemini` text
);
--> statement-breakpoint
CREATE TABLE `spaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`version` integer NOT NULL,
	`ref` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`wid` text NOT NULL,
	`pid` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL
);
