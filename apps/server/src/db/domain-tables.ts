import type { Domain } from "@foliumhq/api/domain";
import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	snakeCase,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { servers } from "./deploy-tables";
import { services } from "./project-tables";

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
		error: text(),
		verifiedAt: timestamp({ withTimezone: true }),
		publishedAt: timestamp({ withTimezone: true }),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index().on(table.serviceId), index().on(table.name)],
);

export const tunnels = snakeCase.table("tunnels", {
	serverId: text()
		.primaryKey()
		.references(() => servers.id, { onDelete: "cascade" }),
	tunnelId: text().notNull(),
	token: text().notNull(),
});
