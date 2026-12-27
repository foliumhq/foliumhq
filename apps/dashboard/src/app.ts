import interUrl from "@foliumhq/ui/assets/inter-latin.woff2?url";
import { Schema } from "effect";
import { Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { HomePage } from "#pages/home-page";
import { NotFoundPage } from "#pages/not-found-page";
import { ProjectPage } from "#pages/p/project-page";
import { PricingPage } from "#pages/pricing-page";
import { DemoBackend } from "./demo-backend";
import { AppRoute } from "./routes";

const AppMessage = UiSchema.TaggedEnum({
	ChangedRoute: { route: AppRoute },
});

export const AppNoDeps = Html.component({
	name: "App",
	props: Schema.Struct({ route: AppRoute }),
	model: Schema.Struct({ route: AppRoute }),
	message: AppMessage,
}).make({
	init: ($) => ({ route: $.props.route }),
	onPropsChange: ({ route }) => AppMessage.ChangedRoute({ route }),
	update: {
		ChangedRoute: (_, { route }) => ({ route }),
	},
	subscriptions: ({ model }) => [
		Router.subscription(AppRoute, model.route, (route) =>
			AppMessage.ChangedRoute({ route }),
		),
	],
	head: () => [
		HtmlHead.link({
			rel: "preload",
			href: interUrl,
			as: "font",
			type: "font/woff2",
			crossorigin: "",
		}),
	],
	view: (h, { route }) =>
		AppRoute.match(route, {
			Index: () => HomePage(h, { key: "home" }),
			Pricing: () => PricingPage(h, { key: "pricing" }),
			Project: ({ params }) =>
				ProjectPage(h, { key: params.id, props: { id: params.id } }),
			NotFound: () => NotFoundPage(h, { key: "not-found" }),
		}),
});

export const App = AppNoDeps.pipe(Component.provide(DemoBackend));
