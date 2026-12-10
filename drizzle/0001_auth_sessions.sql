CREATE TABLE `auth_sessions` (
	`jti` varchar(36) NOT NULL,
	`openId` varchar(64) NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`revokedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `auth_sessions_jti` PRIMARY KEY(`jti`)
);
--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD CONSTRAINT `auth_sessions_openId_users_openId_fk` FOREIGN KEY (`openId`) REFERENCES `users`(`openId`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `auth_sessions_openId_idx` ON `auth_sessions` (`openId`);--> statement-breakpoint
CREATE INDEX `auth_sessions_expiresAt_idx` ON `auth_sessions` (`expiresAt`);