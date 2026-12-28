import { Project } from "@foliumhq/protocol/deployment";
import { Route, Router } from "effect/ui";

export const DashboardRoute = Route.union({
	Projects: Route.make("/"),
	Project: Route.make("/projects/:id", { params: { id: Project.fields.id } }),
	NotFound: Route.make("/*"),
});
export const Navigation = Router.navigable(DashboardRoute);
