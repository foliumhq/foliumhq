import type { Deployment, LogLine } from "@foliumhq/api/deployment";
import type { Project } from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import { sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	index,
	integer,
	jsonb,
	primaryKey,
	snakeCase,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import type { Answers } from "../daemon/protocol";
import type { Router } from "../network/find-router";
import { organizations } from "./auth-tables";
import { projects, services } from "./project-tables";

const id = text()
	.primaryKey()
	.default(sql`gen_random_uuid()`);
const createdAt = timestamp({ withTimezone: true }).notNull().defaultNow();

export type StoredPhase = {
	readonly status: Deployment["build"]["status"];
	readonly where: string | null;
	readonly startedAt: number | null;
	readonly finishedAt: number | null;
	readonly received?: Deployment["build"]["received"];
};

export const servers = snakeCase.table(
	"servers",
	{
		id,
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		name: text().notNull(),
		provider: text().$type<Server["provider"]>().notNull().default("own"),
		location: text().notNull().default(""),
		specs: text().notNull().default(""),
		status: text().$type<Server["status"]>().notNull(),
		freePercent: integer().notNull().default(100),
		error: text(),
		address: text(),
		localAddress: text(),
		closestRelay: text(),
		meshKey: text(),
		meshEndpoint: text(),
		router: text().$type<Router>(),
		vendor: text(),
		meshNumber: integer().notNull().generatedAlwaysAsIdentity(),
		credentialHash: text().notNull().unique(),
		purgeAt: timestamp({ withTimezone: true }),
		createdAt,
	},
	(table) => [index().on(table.organizationId)],
);

export const serverHeartbeats = snakeCase.table("server_heartbeats", {
	serverId: text()
		.primaryKey()
		.references(() => servers.id, { onDelete: "cascade" }),
	seenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

const pair = {
	serverId: text()
		.notNull()
		.references(() => servers.id, { onDelete: "cascade" }),
	peerId: text()
		.notNull()
		.references(() => servers.id, { onDelete: "cascade" }),
};

export const serverLinks = snakeCase.table(
	"server_links",
	{
		...pair,
		isConnected: boolean().notNull(),
		changedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.serverId, table.peerId] }),
		index().on(table.peerId),
	],
);

export const linkRequests = snakeCase.table(
	"link_requests",
	{ ...pair, expiresAt: timestamp({ withTimezone: true }).notNull() },
	(table) => [
		primaryKey({ columns: [table.serverId, table.peerId] }),
		index().on(table.peerId),
	],
);

export const networkChecks = snakeCase.table(
	"network_checks",
	{
		id,
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		tokenHash: text().notNull(),
		hostname: text().notNull(),
		vendor: text(),
		address: text(),
		router: text().$type<Router>().notNull(),
		problem: text(),
		answers: jsonb().$type<Answers>().notNull(),
		createdAt,
	},
	(table) => [
		index().on(table.organizationId),
		index().on(table.tokenHash, table.createdAt),
	],
);

export const volumeRemovals = snakeCase.table(
	"volume_removals",
	{
		serviceId: text().notNull(),
		serverId: text()
			.notNull()
			.references(() => servers.id, { onDelete: "cascade" }),
	},
	(table) => [primaryKey({ columns: [table.serverId, table.serviceId] })],
);

export const installTokens = snakeCase.table("install_tokens", {
	tokenHash: text().primaryKey(),
	organizationId: text()
		.notNull()
		.references(() => organizations.id, { onDelete: "cascade" }),
	replaces: text(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
});

export const deployments = snakeCase.table(
	"deployments",
	{
		id,
		serviceId: text()
			.notNull()
			.references(() => services.id, { onDelete: "cascade" }),
		serverId: text().references(() => servers.id, { onDelete: "set null" }),
		image: text(),
		port: integer(),
		privateHost: integer(),
		internalPort: integer(),
		startCommand: text(),
		commit: jsonb().$type<Deployment["commit"]>(),
		volume: jsonb().$type<{ path: string | null; isFile: boolean }>(),
		variables: jsonb().$type<Record<string, string>>(),
		status: text().$type<Deployment["status"]>().notNull().default("running"),
		build: jsonb().$type<StoredPhase>().notNull(),
		deploy: jsonb().$type<StoredPhase>().notNull(),
		start: jsonb().$type<StoredPhase>().notNull(),
		error: text(),
		createdAt,
	},
	(table) => [index().on(table.serviceId), index().on(table.serverId)],
);

export const deploymentLogs = snakeCase.table(
	"deployment_logs",
	{
		line: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
		deploymentId: text()
			.notNull()
			.references(() => deployments.id, { onDelete: "cascade" }),
		phase: text().$type<LogLine["phase"]>().notNull(),
		text: text().notNull(),
		at: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index().on(table.deploymentId, table.line)],
);

export const buildOffsets = snakeCase.table("build_offsets", {
	deploymentId: text()
		.primaryKey()
		.references(() => deployments.id, { onDelete: "cascade" }),
	sandboxId: text().notNull(),
	stdoutOffset: integer().notNull(),
	stderrOffset: integer().notNull(),
});

export const imports = snakeCase.table(
	"imports",
	{
		id,
		projectId: text()
			.notNull()
			.references(() => projects.id, { onDelete: "cascade" }),
		repo: text().notNull(),
		status: text()
			.$type<Project["imports"][number]["status"]>()
			.notNull()
			.default("reading"),
		error: text(),
		createdAt,
	},
	(table) => [index().on(table.projectId)],
);
