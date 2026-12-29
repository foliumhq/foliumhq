import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Reader } from "@foliumhq/live/live";
import {
	and,
	eq,
	getTableColumns,
	gt,
	isNull,
	type SQL,
	sql,
} from "drizzle-orm";
import { Effect } from "effect";
import { members } from "../db/auth-tables";
import { projects, services } from "../db/project-tables";

export const findProject = Effect.fn("findProject")(function* (id: string) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [project] = yield* db
		.select(getTableColumns(projects))
		.from(projects)
		.innerJoin(members, eq(members.organizationId, projects.organizationId))
		.where(and(eq(projects.id, id), eq(members.userId, user.id)));
	if (project === undefined) {
		return yield* new NotFound({ entity: "project", id });
	}
	return project;
});

const findServiceWhere = Effect.fn("findServiceWhere")(function* (
	id: string,
	condition: SQL | undefined,
) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [service] = yield* db
		.select(getTableColumns(services))
		.from(services)
		.innerJoin(projects, eq(projects.id, services.projectId))
		.innerJoin(members, eq(members.organizationId, projects.organizationId))
		.where(and(eq(services.id, id), eq(members.userId, user.id), condition));
	if (service === undefined) {
		return yield* new NotFound({ entity: "service", id });
	}
	return service;
});

export const findService = (id: string) =>
	findServiceWhere(id, isNull(services.purgeAt));

export const findDeletedService = (id: string) =>
	findServiceWhere(id, gt(services.purgeAt, sql`now()`));

export const checkMember = Effect.fn("checkMember")(function* (id: string) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [member] = yield* db
		.select()
		.from(members)
		.where(and(eq(members.organizationId, id), eq(members.userId, user.id)));
	if (member === undefined) {
		return yield* new NotFound({ entity: "organization", id });
	}
});
