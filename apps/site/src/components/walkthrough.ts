import {
	Card,
	CardRow,
	CardRowDetail,
	CardTitle,
} from "@foliumhq/ui/components/card";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { TabsList, TabsTrigger } from "@foliumhq/ui/components/tabs";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Tabs } from "effect/ui/kit";
import {
	Box,
	Check,
	ChevronRight,
	CircleCheck,
	GitBranch,
	GitCommitHorizontal,
	Globe,
	HardDrive,
	Server,
} from "lucide";

const steps = [
	{ value: "machines", label: "Connect a server" },
	{ value: "repository", label: "Select a repository" },
	{ value: "deployments", label: "Push to deploy" },
];

const machines = [
	{ name: "app-1", provider: "Hetzner", specs: "4 vCPU · 8 GB", icon: Server },
	{
		name: "app-2",
		provider: "DigitalOcean",
		specs: "2 vCPU · 4 GB",
		icon: Server,
	},
	{ name: "home", provider: "Mini PC", specs: "16 GB", icon: HardDrive },
];

const WalkthroughMessage = UiSchema.TaggedEnum({
	SelectedStep: { step: Schema.String },
});

export const Walkthrough = Html.component({
	name: "Walkthrough",
	model: Schema.Struct({ step: Schema.String }),
	message: WalkthroughMessage,
}).make({
	init: () => ({ step: "machines" }),
	update: {
		SelectedStep: (_, { step }) => ({ step }),
	},
	view: (h, { step }) =>
		Tabs(h, {
			props: {
				value: step,
				tabs: steps,
				orientation: "vertical",
				keepMounted: true,
			},
			onEmit: ({ value }) => WalkthroughMessage.SelectedStep({ step: value }),
			view: (tabs) =>
				tabs.root(h.div.class("wrap section workflow")).children(
					h.div(
						h.h2("From GitHub to production."),
						h.p
							.class("lead")
							.children(
								"Folium is a deployment platform for servers you own. Each project has a canvas that shows how services connect and which machines run them.",
							),
						tabs
							.list(TabsList(h).class("mt-7 md:mt-6"))
							.attr("aria-label", "Deployment steps")
							.children(
								steps.map(({ value, label }) =>
									tabs.tab({ element: TabsTrigger(h), value }).children(
										label,
										Icon(h, {
											icon: ChevronRight,
											class:
												"-translate-x-1.5 opacity-0 transition duration-250 ease-(--ease-spring) group-data-active:translate-x-0 group-data-active:opacity-100 max-md:hidden",
										}),
									),
								),
							),
					),
					h.div.class("example").children(
						tabs.panel({ element: Card(h), value: "machines" })?.children(
							CardTitle(h).children("Storefront servers"),
							machines.map(({ name, provider, specs, icon }) =>
								CardRow(h).children(
									Icon(h, { icon, class: "size-[19px]" }),
									h.div(name, h.small(provider)),
									CardRowDetail(h).children(specs),
									StatusDot(h, { status: "online" }),
								),
							),
						),
						tabs
							.panel({ element: Card(h), value: "repository" })
							?.children(
								CardTitle(h).children("GitHub repository"),
								CardRow(h).children(
									Icon(h, { icon: Box, class: "size-[19px]" }),
									"acme/storefront",
									Icon(h, { icon: Check, class: "ml-auto size-[19px]" }),
								),
								CardRow(h).children(
									Icon(h, { icon: GitBranch, class: "size-[19px]" }),
									"Branch",
									CardRowDetail(h).children("main"),
								),
								CardRow(h).children(
									Icon(h, { icon: Server, class: "size-[19px]" }),
									"Deploy API to",
									CardRowDetail(h).children("app-1 · app-2"),
								),
							),
						tabs
							.panel({ element: Card(h), value: "deployments" })
							?.children(
								CardTitle(h).children("API deployment"),
								CardRow(h).children(
									Icon(h, { icon: GitCommitHorizontal, class: "size-[19px]" }),
									"Add order search",
									CardRowDetail(h).children("7be2c44"),
								),
								CardRow(h).children(
									Icon(h, { icon: CircleCheck, class: "size-[19px]" }),
									"Build complete",
									CardRowDetail(h).children("main"),
								),
								CardRow(h).children(
									Icon(h, { icon: Globe, class: "size-[19px]" }),
									"api.example.com",
									CardRowDetail(h).children("2 replicas"),
									StatusDot(h, { status: "online" }),
								),
							),
					),
				),
		}),
});
