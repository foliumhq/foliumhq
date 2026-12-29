# @foliumhq/live

Convex's model on Postgres, [Drizzle](https://orm.drizzle.team) and Effect RPC. It knows nothing about Folium or auth.

- **Queries** read, and rerun by themselves when a table they read changes. Each statement gets one second.
- **Mutations** read and write in one serializable transaction. They can rerun on a conflict, so they only touch the database.
- **Actions** call the outside world. A mutation schedules one, and it exists only if the mutation saves.

An action has three parts, so it's always clear what is in a transaction:

| Part        | Transaction                           | Runs                                                                  |
| ----------- | ------------------------------------- | --------------------------------------------------------------------- |
| `run`       | none                                  | at most once. Wrap each SDK call in `Effect.tryPromise`               |
| `onSuccess` | one, with the action's own completion | when `run` finishes                                                   |
| `onFailure` | one, with the action's own completion | when `run` throws, `onSuccess` can't save, or the server stops midway |

Only one of `onSuccess` and `onFailure` is ever saved. After a crash, `onFailure` runs about 30 seconds later.

The contract, safe to import in the browser:

```ts
import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Rpc, RpcGroup } from "effect/rpc";

export class ServicesRpc extends RpcGroup.make(
	LiveRpc.query("ProjectServices", {
		payload: { projectId: Schema.String },
		success: Schema.Array(Service),
	}),
	Rpc.make("ConnectRepo", {
		payload: { serviceId: Schema.String, repo: Schema.String },
		success: Schema.Void,
	}),
) {}
```

The server:

```ts
import * as Action from "@foliumhq/live/action";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";

const createHook = Action.make("CreateHook", {
	payload: { serviceId: Schema.String, repo: Schema.String },
	success: Schema.Number,
});

export const ServicesLive = LiveHandlers.toLayer(ServicesRpc)({
	ProjectServices: Effect.fn("ProjectServices")(function* ({ projectId }) {
		const db = yield* Reader;
		return yield* db
			.select()
			.from(services)
			.where(eq(services.projectId, projectId));
	}),
	ConnectRepo: Effect.fn("ConnectRepo")(function* ({ serviceId, repo }) {
		const db = yield* Writer;
		yield* db
			.update(services)
			.set({ repo, status: "connecting" })
			.where(eq(services.id, serviceId));
		yield* createHook.schedule({ serviceId, repo });
	}),
});

export const CreateHookLive = createHook.toLayer({
	run: Effect.fn("CreateHook")(function* ({ repo }) {
		const { data } = yield* Effect.tryPromise(() =>
			octokit.rest.repos.createWebhook(getHook(repo)),
		);
		return data.id;
	}),
	onSuccess: Effect.fn("CreateHook.onSuccess")(function* (
		{ serviceId },
		hookId,
	) {
		const db = yield* Writer;
		yield* db
			.update(services)
			.set({ hookId, status: "connected" })
			.where(eq(services.id, serviceId));
	}),
	onFailure: Effect.fn("CreateHook.onFailure")(function* (
		{ serviceId },
		{ message },
	) {
		const db = yield* Writer;
		yield* db
			.update(services)
			.set({ status: "failed", error: message })
			.where(eq(services.id, serviceId));
	}),
});
```

`ServicesLive` needs `CreateHookLive`: leaving it out is a type error.

In the browser, `LiveClient.make(ServicesRpc)` gives a client whose queries reconnect when the server restarts.

`RpcGroup.make(...).middleware(Auth)` makes every call in a group require auth. `Live.layer` needs a `PgClient`, and adds its triggers to the tables that exist when it starts, so run migrations first.

`bun run test` starts a throwaway Postgres, so it needs Docker.
