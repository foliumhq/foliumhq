import type { Role } from "@foliumhq/api/organization";
import {
	boolean,
	index,
	integer,
	snakeCase,
	text,
	timestamp,
} from "drizzle-orm/pg-core";

const createdAt = timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp({ withTimezone: true }).notNull().defaultNow();

export const users = snakeCase.table("users", {
	id: text().primaryKey(),
	name: text().notNull(),
	email: text().notNull().unique(),
	emailVerified: boolean().notNull().default(false),
	image: text(),
	createdAt,
	updatedAt,
});

export const sessions = snakeCase.table(
	"sessions",
	{
		id: text().primaryKey(),
		userId: text()
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		token: text().notNull().unique(),
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		ipAddress: text(),
		userAgent: text(),
		activeOrganizationId: text(),
		isCli: boolean().notNull().default(false),
		createdAt,
		updatedAt,
	},
	(table) => [index().on(table.userId)],
);

export const accounts = snakeCase.table(
	"accounts",
	{
		id: text().primaryKey(),
		userId: text()
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		accountId: text().notNull(),
		providerId: text().notNull(),
		accessToken: text(),
		refreshToken: text(),
		idToken: text(),
		accessTokenExpiresAt: timestamp({ withTimezone: true }),
		refreshTokenExpiresAt: timestamp({ withTimezone: true }),
		scope: text(),
		password: text(),
		createdAt,
		updatedAt,
	},
	(table) => [index().on(table.userId)],
);

export const verifications = snakeCase.table(
	"verifications",
	{
		id: text().primaryKey(),
		identifier: text().notNull(),
		value: text().notNull(),
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		createdAt,
		updatedAt,
	},
	(table) => [index().on(table.identifier)],
);

export const organizations = snakeCase.table("organizations", {
	id: text().primaryKey(),
	name: text().notNull(),
	slug: text().notNull().unique(),
	logo: text(),
	metadata: text(),
	createdAt,
});

export const members = snakeCase.table(
	"members",
	{
		id: text().primaryKey(),
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		userId: text()
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		role: text().$type<Role>().notNull().default("member"),
		createdAt,
	},
	(table) => [index().on(table.userId), index().on(table.organizationId)],
);

export const invitations = snakeCase.table(
	"invitations",
	{
		id: text().primaryKey(),
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		inviterId: text()
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		email: text().notNull(),
		role: text(),
		status: text().notNull().default("pending"),
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		createdAt,
	},
	(table) => [index().on(table.organizationId)],
);

export const invites = snakeCase.table(
	"invites",
	{
		id: text().primaryKey(),
		organizationId: text()
			.notNull()
			.references(() => organizations.id, { onDelete: "cascade" }),
		inviterId: text()
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		createdAt,
	},
	(table) => [index().on(table.organizationId)],
);

export const deviceCodes = snakeCase.table("device_codes", {
	id: text().primaryKey(),
	deviceCode: text().notNull().unique(),
	userCode: text().notNull().unique(),
	userId: text().references(() => users.id, { onDelete: "cascade" }),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
	status: text().notNull(),
	lastPolledAt: timestamp({ withTimezone: true }),
	pollingInterval: integer(),
	clientId: text(),
	scope: text(),
});
