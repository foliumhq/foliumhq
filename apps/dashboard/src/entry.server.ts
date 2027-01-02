import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import { document } from "virtual:effect/ui/document";
import { demoState } from "#api/services/demo-state";
import { App } from "./app";
import { AppRoute } from "./routes";

export default layerHttp(App, { routes: AppRoute, document });

export const prerender = [
	AppRoute.Index.href(),
	AppRoute.Pricing.href(),
	AppRoute.App.href(),
	...demoState.invites.map(({ id }) =>
		AppRoute.Invite.href({ params: { token: id } }),
	),
	...["acme", "folium"].flatMap((id) => [
		AppRoute.Organization.href({ params: { id } }),
		AppRoute.NewProject.href({ params: { id } }),
	]),
	...demoState.projects.map(({ id }) =>
		AppRoute.Project.href({ params: { id } }),
	),
	...demoState.projects.flatMap(({ id, services }) =>
		services
			.filter(({ kind }) => kind === "database")
			.map((service) =>
				AppRoute.Database.href({ params: { id, serviceId: service.id } }),
			),
	),
	"/404",
];
