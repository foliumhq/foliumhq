import type { DatabaseHost, Hosting } from "@foliumhq/api/hosting";
import {
	jsonb,
	primaryKey,
	snakeCase,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { organizations } from "./auth-tables";
import { deployments, servers } from "./deploy-tables";
import { services } from "./project-tables";

export const hostAccounts = snakeCase.table(
	"host_accounts",
	{
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		host: text().$type<DatabaseHost>().notNull(),
		encryptedTokens: text().notNull(),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [primaryKey({ columns: [table.organizationId, table.host] })],
);

export const hostings = snakeCase.table("hostings", {
	serviceId: text()
		.primaryKey()
		.references(() => services.id, { onDelete: "cascade" }),
	host: text().$type<DatabaseHost>().notNull(),
	status: text().$type<Hosting["status"]>().notNull(),
	moveId: text().notNull(),
	database: text().notNull(),
	url: text(),
	connectionUrl: text(),
	oldServerId: text().references(() => servers.id, { onDelete: "set null" }),
	oldCopyUntil: timestamp({ withTimezone: true }),
	gatewayDeploymentId: text().references(() => deployments.id, {
		onDelete: "set null",
	}),
	gatewayPassword: text(),
	appIds: jsonb().$type<ReadonlyArray<string>>().notNull().default([]),
	error: text(),
	updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
