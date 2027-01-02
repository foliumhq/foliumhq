import { Schema } from "effect";
import { Route } from "effect/ui";

export const AppRoute = Route.union({
	Index: Route.make("/"),
	Pricing: Route.make("/pricing"),
	App: Route.make("/app"),
	SignIn: Route.make("/sign-in"),
	Device: Route.make("/device"),
	Invite: Route.make("/invite/:token", {
		params: { token: Schema.String },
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
	Database: Route.make("/p/:id/databases/:serviceId", {
		params: { id: Schema.String, serviceId: Schema.String },
	}),
	NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
