import { Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { services } from "../db/project-tables";
import { pickFreeName } from "../pick-free-name";

export const getFreeName = Effect.fn("getFreeName")(function* (
	projectId: string,
	name: string,
) {
	const db = yield* Reader;
	const existing = yield* db
		.select({ name: services.name })
		.from(services)
		.where(eq(services.projectId, projectId));
	return pickFreeName(
		name,
		existing.map((other) => other.name),
	);
});
