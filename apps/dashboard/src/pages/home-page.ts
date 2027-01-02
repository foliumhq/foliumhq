import { AccordionItem } from "@foliumhq/ui/components/accordion";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { Option, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { ArrowRight } from "lucide";
import { Hero, HeroLaunchRef } from "#components/site/hero";
import { pageHead } from "#components/site/page-head";
import { Questions } from "#components/site/questions";
import { SiteFooter } from "#components/site/site-footer";
import { HeaderLaunchRef, SiteHeader } from "#components/site/site-header";
import { VisitorGlobe } from "#components/visitor-globe";
import { Walkthrough } from "#components/walkthrough";
import { ProjectCanvas } from "#projects/components/canvas/project-canvas";
import { Stage } from "#projects/components/canvas/stage";

const Slot = Schema.Struct({
	top: Schema.Finite,
	left: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
});

const Opener = Schema.Literals(["header", "hero", "workspace"]);
type Opener = typeof Opener.Type;

export const HomePageMessage = UiSchema.TaggedEnum({
	RequestedWorkspace: { opener: Opener },
	MeasuredClosedSlot: { slot: Slot },
	PaintedLift: {},
	FinishedMoving: {},
	RequestedSite: {},
	MeasuredOpenSlot: { slot: Slot },
	ClickedWatch: {},
	ChangedMotion: { isReduced: Schema.Boolean },
});

const SlotRef = Html.ref("WorkspaceSlot", "section");

const openerRefs = {
	header: HeaderLaunchRef,
	hero: HeroLaunchRef,
	workspace: null,
} satisfies Record<Opener, unknown>;

export const HomePage = Html.component({
	name: "HomePage",
	model: Schema.Struct({
		stage: Stage,
		slot: Slot,
		opener: Opener,
		deployRequests: Schema.Finite,
		isMotionReduced: Schema.Boolean,
	}),
	message: HomePageMessage,
	restore: false,
}).make({
	init: () => ({
		stage: "preview" as const,
		slot: { top: 0, left: 0, width: 0, height: 0 },
		opener: "workspace" as const,
		deployRequests: 0,
		isMotionReduced: false,
	}),
	update: ($, message) => {
		const { stage, slot, opener } = $.model;
		const waitForMove = HtmlCommand.waitForAnimations(SlotRef, () =>
			HomePageMessage.FinishedMoving(),
		);

		return HomePageMessage.match(message, {
			RequestedWorkspace: ({ opener }) => {
				if (stage === "closing") {
					return $.evolve({ stage: "opening" as const }).run(waitForMove);
				}
				if (stage !== "preview") return $.model;
				return $.evolve({ opener }).run(
					HtmlCommand.measure(SlotRef, (rect) =>
						HomePageMessage.MeasuredClosedSlot({
							slot: Option.getOrElse(rect, () => slot),
						}),
					),
				);
			},
			MeasuredClosedSlot: ({ slot }) =>
				$.evolve({ stage: "lifted" as const, slot }).run(
					HtmlCommand.waitForPaint(() => HomePageMessage.PaintedLift()),
				),
			PaintedLift: () =>
				stage === "lifted"
					? $.evolve({ stage: "opening" as const }).run(waitForMove)
					: $.model,
			RequestedSite: () =>
				stage === "preview" || stage === "closing"
					? $.model
					: $.run(
							HtmlCommand.measure(SlotRef, (rect) =>
								HomePageMessage.MeasuredOpenSlot({
									slot: Option.getOrElse(rect, () => slot),
								}),
							),
						),
			MeasuredOpenSlot: ({ slot }) =>
				$.evolve({ stage: "closing" as const, slot }).run(waitForMove),
			FinishedMoving: () => {
				if (stage === "opening") {
					return $.evolve({ stage: "open" as const });
				}
				if (stage !== "closing") return $.model;
				const closed = $.evolve({ stage: "preview" as const });
				const ref = openerRefs[opener];
				return ref === null
					? closed
					: closed.run(
							HtmlCommand.Focus.make({
								ref,
								options: { preventScroll: true },
							}).pipe(Command.asNoop),
						);
			},
			ClickedWatch: () =>
				$.evolve({ deployRequests: (requests) => requests + 1 }).run(
					HtmlCommand.ScrollIntoView.make({
						ref: SlotRef,
						options: {
							behavior: $.model.isMotionReduced ? "instant" : "smooth",
							block: "center",
						},
					}).pipe(Command.asNoop),
					HtmlCommand.Focus.make({
						ref: SlotRef,
						options: { preventScroll: true },
					}).pipe(Command.asNoop),
				),
			ChangedMotion: ({ isReduced }) =>
				$.evolve({ isMotionReduced: isReduced }),
		});
	},
	subscriptions: () => [
		HtmlSubscription.onMediaQuery(
			"(prefers-reduced-motion: reduce)",
			(isReduced) => HomePageMessage.ChangedMotion({ isReduced }),
		),
	],
	head: () =>
		pageHead({
			title: "Deploy apps to your own servers | Folium",
			description:
				"Connect a VPS or a server at home and deploy GitHub repos, Postgres, Redis and Docker images to it. No open ports. Open source, and your first server is free.",
			path: "/",
		}),
	view: (h, { stage, slot, deployRequests }) => {
		const isExpanded = stage !== "preview";
		const inert = isExpanded ? "" : undefined;

		return h.div(
			SiteHeader(h, {
				isInert: isExpanded,
				onLaunch: HomePageMessage.RequestedWorkspace({ opener: "header" }),
			}),
			h.main(
				Hero(h, {
					isInert: isExpanded,
					onLaunch: HomePageMessage.RequestedWorkspace({ opener: "hero" }),
					onWatch: HomePageMessage.ClickedWatch(),
				}),
				h.section
					.id("demo")
					.ref(SlotRef)
					.class("wrap workspace-slot")
					.attrs({
						"aria-label": "Storefront demo",
						tabindex: "-1",
						"data-stage": stage,
					})
					.style(
						isExpanded
							? {
									"--slot-top": `${slot.top}px`,
									"--slot-left": `${slot.left}px`,
									"--slot-width": `${slot.width}px`,
									"--slot-height": `${slot.height}px`,
								}
							: {},
					)
					.children(
						ProjectCanvas(h, {
							key: "workspace",
							props: {
								projectId: "storefront",
								stage,
								deployRequests,
								canCollapse: true,
							},
							onEmit: {
								RequestedExpand: () =>
									HomePageMessage.RequestedWorkspace({ opener: "workspace" }),
								RequestedCollapse: () => HomePageMessage.RequestedSite(),
							},
						}),
					),
				h.section
					.id("how")
					.attrs({ "aria-label": "How it works", inert })
					.children(Walkthrough(h, { key: "walkthrough" })),
				h.section
					.class("network section")
					.attr("inert", inert)
					.children(
						h.div
							.class("wrap")
							.children(
								h.h2("Choose what’s public."),
								h.p
									.class("lead")
									.children(
										"Your store and database can share one server. Give the store a domain and keep Postgres private.",
									),
							),
						VisitorGlobe(h, { key: "globe" }),
					),
				h.section
					.class("wrap section pricing-link")
					.attr("inert", inert)
					.children(
						h.h2("Manage one server for free."),
						ButtonLink(h, { href: "/pricing" }).children(
							"Compare plans",
							Icon(h, { icon: ArrowRight }),
						),
					),
				Questions(h, {
					isInert: isExpanded,
					children: [
						AccordionItem(h, {
							title: "Can I deploy my own project today?",
							children: [
								"Yes. ",
								h.a
									.attr("href", "https://app.foliumhq.com")
									.children("Sign in with GitHub"),
								", connect a server and pick a repo. Your first server is free.",
							],
						}),
						AccordionItem(h, {
							title: "Can I use it from my terminal, or with an agent?",
							children: [
								"Yes. The CLI does almost everything the canvas does, and ",
								h.a
									.attr("href", "https://docs.foliumhq.com/agents")
									.children("coding agents"),
								" get JSON. Install it with:",
								h.code
									.class("mt-3 block text-foreground text-sm")
									.children("curl -fsSL https://foliumhq.com/cli.sh | sh"),
							],
						}),
						AccordionItem(h, {
							title: "Do I need to move my servers?",
							children: [
								"No. Folium is designed to manage the machines you already rent or own. You keep your provider account and pay your host directly.",
							],
						}),
						AccordionItem(h, {
							title: "Do I need a public IP or open ports?",
							children: [
								"Not on hosted Folium. Your server connects out to it, so ",
								h.a
									.attr("href", "https://docs.foliumhq.com/home-server")
									.children("a server at home"),
								" works too. The install command checks your network first.",
							],
						}),
						AccordionItem(h, {
							title: "Where does my code run?",
							children: [
								"Your apps and databases run on your machines. Repos are built on a temporary machine, so builds don’t slow your server down.",
							],
						}),
						AccordionItem(h, {
							title: "What happens during a deploy?",
							children: [
								"The new version of your app starts next to the old one, and gets traffic once it passes its health check. If it fails, the old version stays live.",
							],
						}),
						AccordionItem(h, {
							title: "How is it different from Coolify or Dokploy?",
							children: [
								"Hosted Folium needs no open ports, but it doesn’t back up databases yet. See how it compares with ",
								h.a
									.attr("href", "https://docs.foliumhq.com/coolify-alternative")
									.children("Coolify"),
								" and ",
								h.a
									.attr("href", "https://docs.foliumhq.com/dokploy-alternative")
									.children("Dokploy"),
								".",
							],
						}),
						AccordionItem(h, {
							title: "Can I self-host Folium?",
							children: [
								"Yes. Folium is open source and free to self-host, with no server limit. You need Docker and a Postgres database, plus a Boat account to build from GitHub. ",
								h.a
									.attr("href", "https://docs.foliumhq.com/self-hosting")
									.children("Read the guide"),
								".",
							],
						}),
					],
				}),
			),
			SiteFooter(h, { isInert: isExpanded }),
		);
	},
});
