import type { PortProtocol } from "@foliumhq/api/public-port";
import { sql } from "drizzle-orm";
import {
	index,
	integer,
	snakeCase,
	text,
	timestamp,
	unique,
} from "drizzle-orm/pg-core";
import { organizations, users } from "./auth-tables";
import { services } from "./project-tables";

export const publicPorts = snakeCase.table(
	"public_ports",
	{
		id: text()
			.primaryKey()
			.default(sql`gen_random_uuid()`),
		organizationId: text().references(() => organizations.id, {
			onDelete: "set null",
		}),
		userId: text().references(() => users.id, { onDelete: "set null" }),
		serviceId: text().references(() => services.id, { onDelete: "set null" }),
		protocol: text().$type<PortProtocol>().notNull(),
		port: integer().notNull(),
		publicPort: integer().notNull(),
		login: text(),
		password: text(),
		allowedIps: text().array().notNull().default([]),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index().on(table.serviceId),
		unique().on(table.protocol, table.publicPort),
	],
);
