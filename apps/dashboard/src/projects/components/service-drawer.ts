import { Service } from "@foliumhq/api/project";
import { getServiceStatus, isDeploying } from "@foliumhq/api/service-status";
import { Button } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { makeTabs } from "effect/ui/kit";
import { ArrowUpRight, ChevronDown, GitCommitHorizontal } from "lucide";
import { CancelDeployment } from "#deployments/commands/cancel-deployment";
import { DeploymentLog } from "#deployments/components/deployment-log";
import { WatchDeploymentLogs } from "#deployments/queries/watch-deployment-logs";
import { Domains } from "#domains/components/domains";
import { serviceIcons } from "./canvas/service-icons";
import { VariablesForm } from "./variables-form";

const DrawerTab = Schema.Literals(["deployments", "variables", "domains"]);
type DrawerTab = typeof DrawerTab.Type;

const DrawerTabs = makeTabs({ value: DrawerTab });

const tabLabels: Record<DrawerTab, string> = {
	deployments: "Deployments",
	variables: "Variables",
	domains: "Domains",
};

const ServiceDrawerMessage = UiSchema.TaggedEnum({
	ClickedFold: {},
	ClickedService: { serviceId: Schema.String },
	SelectedTab: { tab: DrawerTab },
	ClickedRedeploy: { serviceId: Schema.String },
	ClickedCancel: { deploymentId: Schema.String },
	SavedVariables: {},
});

const ServiceDrawerEvents = UiSchema.TaggedEnum({
	Selected: { serviceId: Schema.String },
	RequestedRedeploy: { serviceId: Schema.String },
});

function getShown(
	services: ReadonlyArray<Service>,
	selectedServiceId: string | null,
) {
	return (
		services.find(({ id }) => id === selectedServiceId) ??
		services.find(isDeploying)
	);
}

function getTabs({ kind, port }: Service): ReadonlyArray<DrawerTab> {
	if (kind === "database") return ["deployments"];
	return port === null
		? ["deployments", "variables"]
		: ["deployments", "variables", "domains"];
}

const ServiceDrawerNoDeps = Html.component({
	name: "ServiceDrawer",
	props: Schema.Struct({
		services: Schema.Array(Service),
		selectedServiceId: Schema.NullOr(Schema.String),
		isPreview: Schema.Boolean,
	}),
	model: Schema.Struct({ isFolded: Schema.Boolean, tab: DrawerTab }),
	message: ServiceDrawerMessage,
	events: ServiceDrawerEvents,
	queries: {
		logs: {
			query: WatchDeploymentLogs,
			dropPrevious: true,
			args: ({ props }) => {
				const deployment = getShown(
					props.services,
					props.selectedServiceId,
				)?.deployment;
				return deployment == null ? undefined : { deploymentId: deployment.id };
			},
		},
	},
}).make({
	init: () => ({ isFolded: false, tab: "deployments" as const }),
	update: {
		ClickedFold: ($) => $.evolve({ isFolded: (isFolded) => !isFolded }),
		ClickedService: ($, { serviceId }) =>
			$.emit(ServiceDrawerEvents.Selected({ serviceId })),
		SelectedTab: ($, { tab }) => $.evolve({ tab, isFolded: false }),
		ClickedRedeploy: ($, { serviceId }) =>
			$.evolve({ tab: "deployments" as const }).emit(
				ServiceDrawerEvents.RequestedRedeploy({ serviceId }),
			),
		ClickedCancel: ($, { deploymentId }) =>
			$.run(
				CancelDeployment.make({ deploymentId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: () => Component.noop,
					}),
				),
			),
		SavedVariables: ($) => $.evolve({ tab: "deployments" as const }),
	},
	view: (h, model) => {
		const { services, selectedServiceId, isPreview } = h.props;
		const isFolded = model.isFolded || isPreview;
		const shown = getShown(services, selectedServiceId);
		const fold = Button(h, {
			variant: "ghost",
			size: "none",
			class: "fold",
			onPress: ServiceDrawerMessage.ClickedFold(),
		})
			.attrs({
				"aria-label": isFolded ? "Show drawer" : "Hide drawer",
				"aria-expanded": `${!isFolded}`,
			})
			.children(Icon(h, { icon: ChevronDown }));

		if (shown === undefined || shown.deployment === null) {
			return h.section
				.class("drawer", isFolded && "folded")
				.attr("aria-label", "Deployments")
				.children(
					h.div
						.class("drawer-bar")
						.children(
							h.h2(Icon(h, { icon: GitCommitHorizontal }), "Deployments"),
							h.div.class("drawer-actions").children(fold),
						),
					h.div
						.class("drawer-body drawer-list")
						.attr("inert", isFolded ? "" : undefined)
						.children(
							services.map(
								(service) =>
									service.deployment !== null &&
									h.button
										.key(service.id)
										.class("drawer-row")
										.attr("type", "button")
										.on(
											"click",
											ServiceDrawerMessage.ClickedService({
												serviceId: service.id,
											}),
										)
										.children(
											Icon(h, { icon: serviceIcons[service.kind] }),
											service.name,
											h.code(service.deployment.commit?.sha.slice(0, 7)),
											h.span
												.class("drawer-message")
												.children(service.deployment.commit?.message),
											isDeploying(service) &&
												StatusDot(h, { status: "pending", class: "ml-auto" }),
											getServiceStatus(service) === "live" &&
												StatusDot(h, { status: "online", class: "ml-auto" }),
										),
							),
						),
				);
		}

		const deployment = shown.deployment;
		const tabs = getTabs(shown);
		const domain = shown.domains.find(({ status }) => status === "live");

		return DrawerTabs(h, {
			props: {
				value: tabs.includes(model.tab) ? model.tab : "deployments",
				tabs: tabs.map((value) => ({
					value,
					keepMounted: value === "variables",
				})),
			},
			onEmit: {
				Selected: ({ value }) =>
					ServiceDrawerMessage.SelectedTab({ tab: value }),
			},
			view: (parts) =>
				parts
					.root(h.section.class("drawer", isFolded && "folded"))
					.attr("aria-label", shown.name)
					.children(
						h.div.class("drawer-bar").children(
							h.h2(Icon(h, { icon: serviceIcons[shown.kind] }), shown.name),
							parts
								.list(h.div.class("drawer-tabs"))
								.children(
									tabs.map((value) =>
										parts
											.tab({ element: h.button, value })
											.children(tabLabels[value]),
									),
								),
							h.div.class("drawer-actions").children(
								domain !== undefined &&
									ButtonLink(h, {
										href: `https://${domain.name}`,
										variant: "outline",
										size: "sm",
									})
										.attrs({ target: "_blank", rel: "noreferrer" })
										.children("Open site", Icon(h, { icon: ArrowUpRight })),
								!isDeploying(shown) &&
									Button(h, {
										variant: "outline",
										size: "sm",
										onPress: ServiceDrawerMessage.ClickedRedeploy({
											serviceId: shown.id,
										}),
									}).children("Redeploy"),
								isDeploying(shown) &&
									Button(h, {
										variant: "ghost",
										size: "sm",
										onPress: ServiceDrawerMessage.ClickedCancel({
											deploymentId: deployment.id,
										}),
									}).children("Cancel"),
								fold,
							),
						),
						h.div
							.class("drawer-body")
							.attr("inert", isFolded ? "" : undefined)
							.children(
								parts.panel({ element: h.div, value: "deployments" })?.children(
									DeploymentLog(h, {
										deployment,
										lines: AsyncResult.isSuccess(h.queries.logs)
											? h.queries.logs.value
											: [],
									}),
								),
								tabs.includes("variables") &&
									parts.panel({ element: h.div, value: "variables" })?.children(
										VariablesForm(h, {
											key: `variables-${shown.id}`,
											props: { serviceId: shown.id },
											onEmit: {
												Saved: () => ServiceDrawerMessage.SavedVariables(),
											},
										}),
									),
								tabs.includes("domains") &&
									parts.panel({ element: h.div, value: "domains" })?.children(
										Domains(h, {
											key: `domains-${shown.id}`,
											props: { service: shown },
										}),
									),
							),
					),
		});
	},
});

export const ServiceDrawer = ServiceDrawerNoDeps.pipe(
	Component.provide([WatchDeploymentLogs.layer, CancelDeployment.layer]),
);
