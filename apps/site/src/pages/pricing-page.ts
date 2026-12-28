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

const plans = [
	{
		name: "Free",
		price: "$0",
		features: ["1 server", "Bring your own server"],
	},
	{
		name: "Hobby",
		price: "$5",
		features: ["3 servers", "$5 in monthly usage credit"],
	},
	{
		name: "Pro",
		price: "$20",
		features: ["Unlimited seats", "$20 in monthly usage credit"],
	},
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
		title: "How do usage credits work?",
		answer:
			"Hobby includes $5 and Pro includes $20 in monthly credit toward hosted Folium usage. We’re still finalizing usage rates.",
	},
	{
		title: "Will self-hosting cost anything?",
		answer:
			"The self-hosted version of Folium will be free. You cover the cost of running it on your infrastructure.",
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
				"Compare Folium’s planned Free, Hobby and Pro plans. Manage one server for free, connect three for $5 a month, or self-host Folium at no charge.",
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
							"Planned monthly prices for hosted Folium. You pay your server provider separately.",
						),
					h.div.class("plans").children(
						plans.map(({ name, price, features }) =>
							h.section(
								h.h2(name),
								h.strong(price, " ", h.small("/ month")),
								features.map((feature) => h.span(feature)),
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
