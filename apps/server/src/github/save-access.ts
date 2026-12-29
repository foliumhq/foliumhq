import { Writer } from "@foliumhq/live/live";
import { inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { services } from "../db/project-tables";

const Repos = Schema.optional(Schema.Array(Schema.Struct({ id: Schema.Int })));

export const Access = Schema.Struct({
	action: Schema.String,
	repositories: Repos,
	repositories_added: Repos,
	repositories_removed: Repos,
});

export const saveAccess = Effect.fn("saveAccess")(function* ({
	action,
	repositories = [],
	repositories_added: added = [],
	repositories_removed: removed = [],
}: typeof Access.Type) {
	const db = yield* Writer;
	const isGone = action === "deleted" || action === "suspend";
	const changes = [
		{ repos: repositories, deploysOnPush: !isGone },
		{ repos: added, deploysOnPush: true },
		{ repos: removed, deploysOnPush: false },
	];
	for (const { repos, deploysOnPush } of changes) {
		yield* db
			.update(services)
			.set({ deploysOnPush })
			.where(
				inArray(
					services.repoId,
					repos.map(({ id }) => id),
				),
			);
	}
});
