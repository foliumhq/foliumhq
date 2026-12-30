import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Reader } from "@foliumhq/live/live";
import {
	and,
	eq,
	getTableColumns,
	gt,
	inArray,
	isNull,
	type SQL,
	sql,
} from "drizzle-orm";
import { Effect } from "effect";
import { members } from "../db/auth-tables";
import { servers } from "../db/deploy-tables";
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
	return member;
});

export const findProjectServers = Effect.fn("findProjectServers")(function* (
	projectId: string,
	serverIds: ReadonlyArray<string>,
) {
	const db = yield* Reader;
	return yield* db
		.select(getTableColumns(servers))
		.from(servers)
		.innerJoin(projects, eq(projects.organizationId, servers.organizationId))
		.where(
			and(
				eq(projects.id, projectId),
				inArray(servers.id, serverIds),
				isNull(servers.purgeAt),
			),
		);
});

export const checkServers = Effect.fn("checkServers")(function* (
	projectId: string,
	serverIds: ReadonlyArray<string>,
) {
	const owned = yield* findProjectServers(projectId, serverIds);
	const id = serverIds.find((id) => !owned.some((server) => server.id === id));
	if (id !== undefined) return yield* new NotFound({ entity: "server", id });
});
