import { Schema } from "effect";
import { Route } from "effect/ui";

export const AppRoute = Route.union({
	Index: Route.make("/"),
	Pricing: Route.make("/pricing"),
	App: Route.make("/app"),
	SignIn: Route.make("/sign-in"),
	Project: Route.make("/p/:id", {
		params: { id: Schema.String },
	}),
	NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
