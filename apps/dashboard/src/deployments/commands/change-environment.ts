import { ProjectChange, environmentPath } from "@foliumhq/protocol/deployment";
import { Effect, Schema } from "effect";
import { Command, Query } from "effect/ui";
import { GetSession } from "#auth";

export class ChangeEnvironment extends Command.Service<ChangeEnvironment>()(
	"deployments/ChangeEnvironment",
	{
		args: ProjectChange.fields,
		error: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const cache = yield* Query.Cache;
			return Effect.fnUntraced(function* ({ projectId, change }) {
				const response = yield* Effect.tryPromise({
					try: (signal) =>
						fetch(environmentPath, {
							method: "POST",
							headers: {
								"Content-Type": "application/json",
							},
							body: JSON.stringify({ projectId, change }),
							signal,
						}),
					catch: () => "Connection lost.",
				});
				if (response.status === 401) {
					yield* cache.invalidate(GetSession.entry({}));
					return yield* Effect.fail("Sign in again to continue.");
				}
				if (response.status === 409)
					return yield* Effect.fail(
						change._tag === "Add"
							? "That name is taken."
							: "The draft changed. Review it and try again.",
					);
				if (!response.ok)
					return yield* Effect.fail("Couldn’t save this change.");
			});
		}),
	);
}
