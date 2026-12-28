import { Writer } from "@foliumhq/live/live";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { members, organizations, users } from "../db/auth-tables";
import { projects } from "../db/project-tables";

const newId = sql<string>`gen_random_uuid()`;

export const createWorkspace = Effect.fn("createWorkspace")(function* (
	userId: string,
) {
	const db = yield* Writer;
	const [membership] = yield* db
		.select()
		.from(members)
		.where(eq(members.userId, userId))
		.limit(1);
	if (membership !== undefined) return;

	const created = yield* db
		.insert(organizations)
		.select(
			db
				.select({
					id: newId.as("id"),
					name: users.name,
					slug: newId.as("slug"),
					logo: sql<null>`null`.as("logo"),
					metadata: sql<null>`null`.as("metadata"),
					createdAt: sql<Date>`now()`.as("created_at"),
				})
				.from(users)
				.where(eq(users.id, userId)),
		)
		.returning({ organizationId: organizations.id });
	for (const { organizationId } of created) {
		yield* db
			.insert(members)
			.values({ id: newId, organizationId, userId, role: "owner" });
		yield* db.insert(projects).values({ organizationId, name: "My project" });
	}
});
