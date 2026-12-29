import { Deployment } from "@foliumhq/api/deployment";
import * as Action from "@foliumhq/live/action";
import { Schema } from "effect";
import { BuildPlan } from "../repos/app";

export const buildImage = Action.make("BuildImage", {
	payload: {
		deploymentId: Schema.String,
		serviceId: Schema.String,
		userId: Schema.NullOr(Schema.String),
		repo: Schema.String,
		repoId: Schema.NullOr(Schema.Int),
		branch: Schema.String,
		commit: Deployment.fields.commit,
		plan: BuildPlan,
	},
	success: Schema.Struct({ port: Schema.NullOr(Schema.Int) }),
});
