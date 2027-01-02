import type { ServiceKind, ServiceSource } from "@foliumhq/api/project";
import { isNull, sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	doublePrecision,
	index,
	integer,
	jsonb,
	snakeCase,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import type { BuildPlan } from "../repos/app";
import type { Answer, Required } from "../suggestions/apply-answer";
import type { Mention } from "../suggestions/scan-text";
import { organizations, users } from "./auth-tables";

const id = text()
	.primaryKey()
	.default(sql`gen_random_uuid()`);
const createdAt = timestamp({ withTimezone: true }).notNull().defaultNow();

export const projects = snakeCase.table(
	"projects",
	{
		id,
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		name: text().notNull(),
		privateNetwork: integer(),
		createdAt,
	},
	(table) => [
		index().on(table.organizationId),
		unique().on(table.organizationId, table.privateNetwork),
	],
);

export const services = snakeCase.table(
	"services",
	{
		id,
		projectId: text()
			.notNull()
			.references(() => projects.id, { onDelete: "cascade" }),
		importId: text(),
		name: text().notNull(),
		kind: text().$type<ServiceKind>().notNull(),
		source: jsonb().$type<ServiceSource>().notNull(),
		repoId: bigint({ mode: "number" }),
		deploysOnPush: boolean().notNull().default(false),
		userId: text().references(() => users.id, { onDelete: "set null" }),
		port: integer(),
		column: doublePrecision().notNull(),
		row: doublePrecision().notNull(),
		isPlacementAutomatic: boolean().notNull().default(true),
		serverIds: text().array().notNull().default([]),
		environment: jsonb().$type<Record<string, string>>().notNull().default({}),
		variables: text().notNull().default(""),
		startCommand: text(),
		healthPath: text(),
		volumePath: text(),
		plan: jsonb().$type<BuildPlan>(),
		purgeAt: timestamp({ withTimezone: true }),
		createdAt,
	},
	(table) => [
		uniqueIndex().on(table.projectId, table.name).where(isNull(table.purgeAt)),
		index().on(table.repoId),
	],
);

export const variableScans = snakeCase.table("variable_scans", {
	serviceId: text()
		.primaryKey()
		.references(() => services.id, { onDelete: "cascade" }),
	sha: text().notNull(),
	found: jsonb().$type<ReadonlyArray<Mention>>().notNull(),
	required: jsonb().$type<ReadonlyArray<Required>>().notNull().default([]),
	answer: jsonb().$type<Answer>(),
	isFinished: boolean().notNull().default(false),
});

export const connections = snakeCase.table(
	"connections",
	{
		from: text()
			.notNull()
			.references(() => services.id, { onDelete: "cascade" }),
		to: text()
			.notNull()
			.references(() => services.id, { onDelete: "cascade" }),
	},
	(table) => [primaryKey({ columns: [table.from, table.to] })],
);
