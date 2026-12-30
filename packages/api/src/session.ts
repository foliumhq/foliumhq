import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Effect, Schema } from "effect";
import { RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { Role } from "./organization";

export const Session = Schema.Struct({
	user: Schema.Struct({
		id: Schema.String,
		name: Schema.String,
		email: Schema.String,
		image: Schema.NullOr(Schema.String),
	}),
	organizations: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			role: Role.pipe(
				Schema.withDecodingDefaultKey(Effect.succeed("owner" as const)),
			),
			projects: Schema.Array(
				Schema.Struct({ id: Schema.String, name: Schema.String }),
			),
		}),
	),
	openProjectId: Schema.NullOr(Schema.String),
});
export type Session = typeof Session.Type;

export class SessionRpc extends RpcGroup.make(
	LiveRpc.query("Session", { payload: {}, success: Session }),
).middleware(Auth) {}
