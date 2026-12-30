import { CurrentUser } from "@foliumhq/api/auth";
import { SessionRpc } from "@foliumhq/api/session";
import { Reader } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { members, organizations, users } from "../db/auth-tables";
import { projects } from "../db/project-tables";

export const SessionLive = LiveHandlers.toLayer(SessionRpc)({
	Session: Effect.fn("Session")(function* () {
		const db = yield* Reader;
		const { id } = yield* CurrentUser;
		const [user] = yield* db.select().from(users).where(eq(users.id, id));
		if (user === undefined) return yield* Effect.die(`User ${id} is gone`);

		const joined = yield* db
			.select({
				id: organizations.id,
				name: organizations.name,
				role: members.role,
			})
			.from(organizations)
			.innerJoin(members, eq(members.organizationId, organizations.id))
			.where(eq(members.userId, id))
			.orderBy(asc(members.createdAt));
		const visible = yield* db
			.select({
				id: projects.id,
				name: projects.name,
				organizationId: projects.organizationId,
			})
			.from(projects)
			.innerJoin(members, eq(members.organizationId, projects.organizationId))
			.where(eq(members.userId, id))
			.orderBy(asc(projects.createdAt));

		const [only, ...others] = visible;
		return {
			user,
			organizations: joined.map((organization) => ({
				...organization,
				projects: visible.filter(
					({ organizationId }) => organizationId === organization.id,
				),
			})),
			openProjectId: only === undefined || others.length > 0 ? null : only.id,
		};
	}),
});
