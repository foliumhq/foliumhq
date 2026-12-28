import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { Dashboard } from "./dashboard";
import { DashboardRoute } from "./routes";

const root = document.getElementById("app");
if (!root) throw new Error("Missing dashboard root");
BrowserHost.mount(Dashboard, Router.props(DashboardRoute), root).pipe(
	Layer.provide(
		BrowserRouter.layerHash({ routes: DashboardRoute, restore: false }),
	),
	Layer.launch,
	Effect.scoped,
	Effect.runFork,
);
