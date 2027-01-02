import type { Domain } from "@foliumhq/api/domain";
import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	primaryKey,
	snakeCase,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { organizations } from "./auth-tables";
import { servers } from "./deploy-tables";
import { projects, services } from "./project-tables";

export const domains = snakeCase.table(
	"domains",
	{
		id: text()
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		serviceId: text()
			.notNull()
			.references(() => services.id, { onDelete: "cascade" }),
		serverId: text().references(() => servers.id, { onDelete: "set null" }),
		name: text().notNull(),
		isFolium: boolean().notNull(),
		status: text().$type<Domain["status"]>().notNull(),
		isDirect: boolean().notNull().default(true),
		directServerId: text().references(() => servers.id, {
			onDelete: "set null",
		}),
		pointsHere: boolean().notNull().default(false),
		error: text(),
		verifiedAt: timestamp({ withTimezone: true }),
		publishedAt: timestamp({ withTimezone: true }),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index().on(table.serviceId), index().on(table.name)],
);

export const removedAddresses = snakeCase.table("removed_addresses", {
	name: text().primaryKey(),
	organizationId: text().references(() => organizations.id, {
		onDelete: "set null",
	}),
	releaseAt: timestamp({ withTimezone: true })
		.notNull()
		.default(sql`now() + interval '30 days'`),
});

export const tunnels = snakeCase.table("tunnels", {
	serverId: text()
		.primaryKey()
		.references(() => servers.id, { onDelete: "cascade" }),
	tunnelId: text().notNull(),
	token: text().notNull(),
});

export const privateProxies = snakeCase.table(
	"private_proxies",
	{
		projectId: text()
			.notNull()
			.references(() => projects.id, { onDelete: "cascade" }),
		serverId: text()
			.notNull()
			.references(() => servers.id, { onDelete: "cascade" }),
		host: integer().notNull(),
	},
	(table) => [primaryKey({ columns: [table.projectId, table.serverId] })],
);
