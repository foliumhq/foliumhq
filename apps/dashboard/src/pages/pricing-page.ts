import { formatServers, plans } from "@foliumhq/api/plan";
import { AccordionItem } from "@foliumhq/ui/components/accordion";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { ArrowRight } from "lucide";
import { pageHead } from "#components/site/page-head";
import { Questions } from "#components/site/questions";
import { SiteFooter } from "#components/site/site-footer";
import { SiteHeader } from "#components/site/site-header";

const offers = [
	{ ...plans.free, extras: ["Bring your own server"] },
	{ ...plans.hobby, extras: [] },
	{ ...plans.pro, extras: ["Unlimited seats"] },
];

const questions = [
	{
		title: "What counts as a server?",
		answer:
			"Each machine you connect to Folium counts as one server. Running more services on that machine doesn't change the count.",
	},
	{
		title: "Does the plan include compute?",
		answer:
			"No. You provide the servers. Folium doesn't charge by CPU core or memory.",
	},
	{
		title: "Is there a traffic limit?",
		answer:
			"Each server gets 100 GB of public traffic a month through each relay, in and out together. Over that, its public addresses stop on that relay until the next month. Private traffic between your servers doesn't count.",
	},
	{
		title: "Does self-hosting cost anything?",
		answer:
			"Folium itself is free, with no server limit. You pay for the machine it runs on, and for a Boat account if you build from GitHub.",
	},
];

export const PricingPage = Html.component({
	name: "PricingPage",
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	head: () =>
		pageHead({
			title: "Folium pricing | Hosted plans and free self-hosting",
			description:
				"Manage one server for free, connect three for $5 a month or ten for $20, or self-host Folium at no charge.",
			path: "/pricing",
		}),
	view: (h) =>
		h.div(
			SiteHeader(h, {}),
			h.main(
				h.div.class("wrap pricing").children(
					h.h1("Pricing"),
					h.p
						.class("lead")
						.children(
							"Monthly prices for hosted Folium. You pay your server provider separately.",
						),
					h.div.class("plans").children(
						offers.map(({ name, dollarsPerMonth, serverLimit, extras }) =>
							h.section(
								h.h2(name),
								h.strong(`$${dollarsPerMonth} `, h.small("/ month")),
								h.span(formatServers(serverLimit)),
								extras.map((extra) => h.span(extra)),
							),
						),
					),
					ButtonLink(h, { href: "/#demo" }).children(
						"Try the demo",
						Icon(h, { icon: ArrowRight }),
					),
				),
				Questions(h, {
					children: questions.map(({ title, answer }) =>
						AccordionItem(h, { title, children: [answer] }),
					),
				}),
			),
			SiteFooter(h, {}),
		),
});
