import { Effect, Schema } from "effect";
import { Route } from "effect/ui";

export const AppRoute = Route.union({
	Index: Route.make("/"),
	Pricing: Route.make("/pricing"),
	App: Route.make("/app"),
	SignIn: Route.make("/sign-in"),
	Device: Route.make("/device", {
		search: {
			user_code: Schema.String.pipe(
				Schema.withDecodingDefaultKey(Effect.succeed("")),
			),
		},
	}),
	Organization: Route.make("/o/:id", {
		params: { id: Schema.String },
	}),
	NewProject: Route.make("/o/:id/new", {
		params: { id: Schema.String },
	}),
	Project: Route.make("/p/:id", {
		params: { id: Schema.String },
	}),
	NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
