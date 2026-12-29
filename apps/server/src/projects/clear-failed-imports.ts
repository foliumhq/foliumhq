import { Writer } from "@foliumhq/live/live";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { imports } from "../db/deploy-tables";

export const clearFailedImports = Effect.fn("clearFailedImports")(function* (
	projectId: string,
) {
	const db = yield* Writer;
	yield* db
		.delete(imports)
		.where(and(eq(imports.projectId, projectId), eq(imports.status, "failed")));
});
