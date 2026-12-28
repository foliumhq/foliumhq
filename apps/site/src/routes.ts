import { Route } from "effect/ui";

export const AppRoute = Route.union({
	Index: Route.make("/"),
	Pricing: Route.make("/pricing"),
	NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
