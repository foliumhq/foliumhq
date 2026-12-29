import { Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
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
		.where(eq(services.projectId, projectId));
	const names = existing.map((other) => other.name);
	const suffixed = names.map((_, index) => `${name}-${index + 2}`);
	return [name, ...suffixed].find((free) => !names.includes(free)) ?? name;
});
