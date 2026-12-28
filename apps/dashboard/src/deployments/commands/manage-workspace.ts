import { Manage, Managed, workspacePath } from "@foliumhq/protocol/deployment";
import { Effect, Redacted, Schema } from "effect";
import { Command, Query } from "effect/ui";
import { GetSession, Secret } from "#auth";

export class ManageWorkspace extends Command.Service<ManageWorkspace>()(
	"deployments/ManageWorkspace",
	{
		args: { workspaceId: Schema.String, action: Manage },
		success: Schema.Struct({ id: Schema.String, token: Schema.NullOr(Secret) }),
		error: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const cache = yield* Query.Cache;
			return Effect.fnUntraced(function* ({ workspaceId, action }) {
				const response = yield* Effect.tryPromise({
					try: (signal) =>
						fetch(workspacePath, {
							method: "POST",
							headers: {
								"Content-Type": "application/json",
								"x-folium-workspace": workspaceId,
							},
							body: JSON.stringify(action),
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
						"That name is taken or the project changed.",
					);
				if (!response.ok)
					return yield* Effect.fail("Couldn’t save your changes.");
				const { id, token } = yield* Effect.tryPromise(() =>
					response.text(),
				).pipe(
					Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Managed))),
					Effect.mapError(() => "Invalid response from Folium."),
				);
				return { id, token: token ? Redacted.make(token) : null };
			});
		}),
	);
}
