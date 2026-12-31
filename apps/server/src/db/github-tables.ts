import {
	bigint,
	boolean,
	index,
	snakeCase,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { deployments } from "./deploy-tables";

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

export const gitHubChecks = snakeCase.table(
	"github_checks",
	{
		deploymentId: text()
			.primaryKey()
			.references(() => deployments.id, { onDelete: "cascade" }),
		checkId: bigint({ mode: "number" }),
		sha: text().notNull(),
		title: text().notNull(),
		isFinished: boolean().notNull(),
	},
	(table) => [index().on(table.checkId)],
);
