import { pickFreeName } from "@foliumhq/api/pick-free-name";
import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { services } from "../db/project-tables";

export const getFreeName = Effect.fn("getFreeName")(function* (
	projectId: string,
	name: string,
) {
	const db = yield* Reader;
	const existing = yield* db
		.select({ name: services.name })
		.from(services)
		.where(and(eq(services.projectId, projectId), isNull(services.purgeAt)));
	return pickFreeName(
		name,
		existing.map((other) => other.name),
	);
});
