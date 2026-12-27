import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";
import { App } from "./app";
import { AppRoute } from "./routes";

const root = document.getElementById("app");
const state = document.getElementById("state")?.textContent;
if (root === null || state == null) {
	throw new Error("The server-rendered page is missing");
}

HtmlHydrate.hydrate(App, Router.props(AppRoute), root, JSON.parse(state)).pipe(
	Layer.provide(BrowserRouter.layer({ routes: AppRoute })),
	Layer.launch,
	Effect.runFork,
);
