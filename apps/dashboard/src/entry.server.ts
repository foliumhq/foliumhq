import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import { document } from "virtual:effect/ui/document";
import { App } from "./app";
import { AppRoute } from "./routes";

export default layerHttp(App, { routes: AppRoute, document });

export const prerender = [
	AppRoute.Index.href(),
	AppRoute.Pricing.href(),
	AppRoute.App.href(),
	AppRoute.Organization.href({ params: { id: "acme" } }),
	AppRoute.Organization.href({ params: { id: "folium" } }),
	AppRoute.NewProject.href({ params: { id: "acme" } }),
	AppRoute.Project.href({ params: { id: "website" } }),
	AppRoute.Project.href({ params: { id: "storefront" } }),
	"/404",
];
