import { NotFound } from "@foliumhq/api/not-found";
import { Reader } from "@foliumhq/live/live";
import { and, eq, gt, sql } from "drizzle-orm";
import { Effect } from "effect";
import { hashToken } from "../daemon/hash-token";
import { invites, organizations, users } from "../db/auth-tables";

export const isUsable = gt(invites.expiresAt, sql`now()`);

export const findInvite = Effect.fn("findInvite")(function* (token: string) {
	const db = yield* Reader;
	const [invite] = yield* db
		.select({
			id: invites.id,
			organizationId: invites.organizationId,
			organization: organizations.name,
			inviter: users.name,
		})
		.from(invites)
		.innerJoin(organizations, eq(organizations.id, invites.organizationId))
		.innerJoin(users, eq(users.id, invites.inviterId))
		.where(and(eq(invites.id, hashToken(token)), isUsable));
	if (invite === undefined) {
		return yield* new NotFound({ entity: "invite", id: token });
	}
	return invite;
});
