import { Deployment } from "@foliumhq/api/deployment";
import * as Action from "@foliumhq/live/action";
import { Schema } from "effect";
import { BuildPlan } from "../repos/app";

export const buildImage = Action.make("BuildImage", {
	payload: {
		deploymentId: Schema.String,
		organizationId: Schema.optional(Schema.String),
		repo: Schema.String,
		branch: Schema.String,
		commit: Deployment.fields.commit,
		plan: BuildPlan,
		repoId: Schema.optional(Schema.NullOr(Schema.Int)),
		userId: Schema.optional(Schema.NullOr(Schema.String)),
		startCommand: Schema.optional(Schema.NullOr(Schema.String)),
	},
	success: Schema.Struct({
		port: Schema.NullOr(Schema.Int),
		savingId: Schema.optional(Schema.String),
	}),
});
