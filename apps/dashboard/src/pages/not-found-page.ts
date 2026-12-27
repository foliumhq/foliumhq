import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { SiteFooter } from "#components/site/site-footer";
import { SiteHeader } from "#components/site/site-header";

export const NotFoundPage = Html.component({
	name: "NotFoundPage",
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	head: () => [
		Head.title("Not found | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h) =>
		h.div(
			SiteHeader(h, {}),
			h.main
				.class("wrap pricing")
				.children(
					h.h1("Not found"),
					ButtonLink(h, { href: "/", class: "mt-8" }).children("Go home"),
				),
			SiteFooter(h, {}),
		),
});
