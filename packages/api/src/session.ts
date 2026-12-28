import { Schema } from "effect";
import { RpcGroup } from "effect/rpc";
import { authQuery } from "./auth";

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
			projects: Schema.Array(
				Schema.Struct({ id: Schema.String, name: Schema.String }),
			),
		}),
	),
	openProjectId: Schema.NullOr(Schema.String),
});
export type Session = typeof Session.Type;

export class SessionRpc extends RpcGroup.make(
	authQuery("Session", { payload: {}, success: Session }),
) {}
