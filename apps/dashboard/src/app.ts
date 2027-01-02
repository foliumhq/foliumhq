import interUrl from "@foliumhq/ui/assets/inter-latin.woff2?url";
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Folium, isLive } from "#api/services/folium";
import { AppPage } from "#pages/app-page";
import { DevicePage } from "#pages/device-page";
import { HomePage } from "#pages/home-page";
import { InvitePage } from "#pages/invite-page";
import { NotFoundPage } from "#pages/not-found-page";
import { NewProjectPage } from "#pages/o/new-project-page";
import { OrganizationPage } from "#pages/o/organization-page";
import { DatabasePage } from "#pages/p/database-page";
import { ProjectPage } from "#pages/p/project-page";
import { PricingPage } from "#pages/pricing-page";
import { SignInPage } from "#pages/sign-in-page";
import { AppRoute } from "./routes";

const AppMessage = UiSchema.TaggedEnum({
	ChangedRoute: { route: AppRoute },
});

function isZoom(from: AppRoute, to: AppRoute) {
	return (
		(from._tag === "Organization" && to._tag === "Project") ||
		(from._tag === "Project" && to._tag === "Organization")
	);
}

const AppNoDeps = Html.component({
	name: "App",
	props: Schema.Struct({ route: AppRoute }),
	model: Schema.Struct({ route: AppRoute }),
	message: AppMessage,
}).make({
	init: ($) => ({ route: $.props.route }),
	onPropsChange: ({ route }) => AppMessage.ChangedRoute({ route }),
	update: {
		ChangedRoute: ($, { route }) =>
			isZoom($.model.route, route)
				? $.set({ route }).viewTransition()
				: $.set({ route }),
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
			Index: () =>
				isLive ? AppPage(h, { key: "app" }) : HomePage(h, { key: "home" }),
			Pricing: () => PricingPage(h, { key: "pricing" }),
			App: () => AppPage(h, { key: "app" }),
			SignIn: () => SignInPage(h, { key: "sign-in" }),
			Device: () => DevicePage(h, { key: "device" }),
			Invite: ({ params }) =>
				InvitePage(h, { key: params.token, props: { token: params.token } }),
			Organization: ({ params }) =>
				OrganizationPage(h, { key: params.id, props: { id: params.id } }),
			NewProject: ({ params }) =>
				NewProjectPage(h, { key: params.id, props: { id: params.id } }),
			Project: ({ params }) =>
				ProjectPage(h, { key: params.id, props: { id: params.id } }),
			Database: ({ params: { id, serviceId } }) =>
				DatabasePage(h, {
					key: serviceId,
					props: { projectId: id, serviceId },
				}),
			NotFound: () => NotFoundPage(h, { key: "not-found" }),
		}),
});

export const App = AppNoDeps.pipe(
	Component.provide([Folium.layer, AtomRegistry.layer]),
);
