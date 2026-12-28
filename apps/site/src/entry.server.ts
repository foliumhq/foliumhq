import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import { document } from "virtual:effect/ui/document";
import { App } from "./app";
import { AppRoute } from "./routes";

export default layerHttp(App, { routes: AppRoute, document });

export const prerender = [
	AppRoute.Index.href(),
	AppRoute.Pricing.href(),
	"/404",
];
