import { ServiceKind } from "@foliumhq/api/project";
import { Schema } from "effect";

export const BuildPlan = Schema.Struct({
	buildCommand: Schema.NullOr(Schema.String),
	startCommand: Schema.NullOr(Schema.String),
	outputDirectory: Schema.NullOr(Schema.String),
	directory: Schema.optional(Schema.String),
	packages: Schema.optional(Schema.Array(Schema.String)),
});
export type BuildPlan = typeof BuildPlan.Type;

export const App = Schema.Struct({
	name: Schema.String,
	kind: ServiceKind,
	directory: Schema.String,
	summary: Schema.String,
	plan: BuildPlan,
});
export type App = typeof App.Type;
