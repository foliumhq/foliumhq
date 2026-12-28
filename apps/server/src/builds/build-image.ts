import * as Action from "@foliumhq/live/action";
import { Schema } from "effect";
import { BuildPlan } from "../repos/app";

export const buildImage = Action.make("BuildImage", {
	payload: {
		deploymentId: Schema.String,
		repo: Schema.String,
		branch: Schema.String,
		plan: BuildPlan,
	},
});
