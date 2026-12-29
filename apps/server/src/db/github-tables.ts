import { snakeCase, text, timestamp } from "drizzle-orm/pg-core";

const createdAt = timestamp({ withTimezone: true }).notNull().defaultNow();

export const gitHubApps = snakeCase.table("github_apps", {
	clientId: text().primaryKey(),
	encryptedCredentials: text().notNull(),
	createdAt,
});

export const gitHubDeliveries = snakeCase.table("github_deliveries", {
	id: text().primaryKey(),
	createdAt,
});
