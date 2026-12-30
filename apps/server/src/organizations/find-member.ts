import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader } from "@foliumhq/live/live";
import { and, eq, ne } from "drizzle-orm";
import { Effect } from "effect";
import { members } from "../db/auth-tables";

export const findMember = Effect.fn("findMember")(function* (
	organizationId: string,
	userId: string,
) {
	const db = yield* Reader;
	const [member] = yield* db
		.select()
		.from(members)
		.where(
			and(
				eq(members.organizationId, organizationId),
				eq(members.userId, userId),
			),
		);
	if (member === undefined) {
		return yield* new NotFound({ entity: "member", id: userId });
	}
	return member;
});

export const checkOtherOwner = Effect.fn("checkOtherOwner")(function* ({
	organizationId,
	userId,
}: typeof members.$inferSelect) {
	const db = yield* Reader;
	const others = yield* db
		.select()
		.from(members)
		.where(
			and(
				eq(members.organizationId, organizationId),
				eq(members.role, "owner"),
				ne(members.userId, userId),
			),
		);
	if (others.length > 0) return;
	return yield* new Unavailable({
		message: "An organization needs an owner. Make someone else one first",
	});
});
