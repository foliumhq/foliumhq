import type { Deployment } from "@foliumhq/api/deployment";
import { type DatabaseEngine, Service } from "@foliumhq/api/project";
import { Server } from "@foliumhq/api/server";
import {
	getServiceDomain,
	getServiceStatus,
	isDeploying,
} from "@foliumhq/api/service-status";
import { Button } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { makeTabs } from "effect/ui/kit";
import {
	ArrowUpRight,
	ChevronDown,
	GitCommitHorizontal,
	Maximize2,
} from "lucide";
import { Connect } from "#databases/components/connect";
import { DatabaseUsers } from "#databases/components/database-users";
import { Extensions } from "#databases/components/extensions";
import { QueryConsole } from "#databases/components/query-console";
import { CancelDeployment } from "#deployments/commands/cancel-deployment";
import { Deployments } from "#deployments/components/deployments";
import { Log } from "#deployments/components/log";
import { WatchDeploymentLogs } from "#deployments/queries/watch-deployment-logs";
import { WatchDeployments } from "#deployments/queries/watch-deployments";
import { Domains } from "#domains/components/domains";
import { Ports } from "#ports/components/ports";
import { AppRoute } from "#routes";
import { ServerPicker } from "#servers/components/server-picker";
import { getServerWait } from "#servers/get-server-wait";
import { serviceIcons } from "./canvas/service-icons";
import { RawVariables } from "./raw-variables";
import { SettingsForm } from "./settings-form";
import { Variables } from "./variables";

const DrawerTab = Schema.Literals([
	"connect",
	"query",
	"users",
	"extensions",
	"deployments",
	"logs",
	"variables",
	"domains",
	"ports",
	"settings",
]);
type DrawerTab = typeof DrawerTab.Type;

const DrawerTabs = makeTabs({ value: DrawerTab });

const tabLabels: Record<DrawerTab, string> = {
	connect: "Connect",
	query: "Query",
	users: "Users",
	extensions: "Extensions",
	deployments: "Deployments",
	logs: "Logs",
	variables: "Variables",
	domains: "Domains",
	ports: "Ports",
	settings: "Settings",
};

const ServiceDrawerMessage = UiSchema.TaggedEnum({
	ChangedSelection: {},
	ClickedFold: {},
	ClickedService: { serviceId: Schema.String },
	SelectedTab: { tab: DrawerTab, serviceId: Schema.String },
	ClickedDeployment: { deploymentId: Schema.String, serviceId: Schema.String },
	ClickedRedeploy: { serviceId: Schema.String },
	ClickedDelete: { serviceId: Schema.String },
	ClickedCancel: { deploymentId: Schema.String },
	ClickedRawEditor: {},
});

const ServiceDrawerEvents = UiSchema.TaggedEnum({
	Selected: { serviceId: Schema.String },
	RequestedRedeploy: { serviceId: Schema.String },
	RequestedDelete: { serviceId: Schema.String },
});

function getShown(
	services: ReadonlyArray<Service>,
	selectedServiceId: string | null,
) {
	return services.find(({ id }) => id === selectedServiceId);
}

const databaseTabs: Record<DatabaseEngine, ReadonlyArray<DrawerTab>> = {
	postgres: ["connect", "query", "users", "extensions"],
	redis: ["connect", "query"],
};

function getTabs({ source, port }: Service): ReadonlyArray<DrawerTab> {
	if (source._tag === "Database") {
		return [...databaseTabs[source.engine], "deployments", "logs", "settings"];
	}
	return port === null
		? ["deployments", "logs", "variables", "ports", "settings"]
		: ["deployments", "logs", "variables", "domains", "ports", "settings"];
}

function getTab(service: Service, tab: DrawerTab | null) {
	if (tab !== null && getTabs(service).includes(tab)) return tab;
	return service.source._tag === "Database" && tab === null
		? "connect"
		: "deployments";
}

function getLoggedDeployment(
	deployments: ReadonlyArray<Deployment>,
	latest: Deployment,
	tab: DrawerTab,
	deploymentId: string | null,
) {
	const wanted =
		tab === "logs"
			? deployments.find(({ status }) => status === "live")
			: deployments.find(({ id }) => id === deploymentId);
	return wanted ?? deployments[0] ?? latest;
}

const ServiceDrawerNoDeps = Html.component({
	name: "ServiceDrawer",
	props: Schema.Struct({
		projectId: Schema.String,
		services: Schema.Array(Service),
		selectedServiceId: Schema.NullOr(Schema.String),
		isPreview: Schema.Boolean,
		organizationId: Schema.String,
		servers: Schema.NullOr(Schema.Array(Server)),
	}),
	model: Schema.Struct({
		isFolded: Schema.Boolean,
		tab: Schema.NullOr(DrawerTab),
		deploymentId: Schema.NullOr(Schema.String),
		isRawEditor: Schema.Boolean,
	}),
	message: ServiceDrawerMessage,
	events: ServiceDrawerEvents,
	queries: {
		deployments: {
			query: WatchDeployments,
			dropPrevious: true,
			args: ({ props }) => {
				const shown = getShown(props.services, props.selectedServiceId);
				return shown === undefined ? undefined : { serviceId: shown.id };
			},
		},
		logs: {
			query: WatchDeploymentLogs,
			dropPrevious: true,
			args: ({ model, props, queries }) => {
				const { services, selectedServiceId } = props;
				const shown = getShown(services, selectedServiceId);
				if (shown === undefined || shown.deployment === null) return undefined;
				const { id } = getLoggedDeployment(
					AsyncResult.isSuccess(queries.deployments)
						? queries.deployments.value
						: [],
					shown.deployment,
					getTab(shown, model.tab),
					model.deploymentId,
				);
				return { deploymentId: id };
			},
		},
	},
}).make({
	init: () => ({
		isFolded: false,
		tab: null,
		deploymentId: null,
		isRawEditor: false,
	}),
	onPropsChange: ({ selectedServiceId }, previous) =>
		selectedServiceId !== previous.selectedServiceId
			? ServiceDrawerMessage.ChangedSelection()
			: undefined,
	update: {
		ChangedSelection: ($) => {
			const shown = getShown($.props.services, $.props.selectedServiceId);
			if (shown === undefined) {
				return $.evolve({ tab: null, deploymentId: null });
			}
			return $.model.tab === null && isDeploying(shown)
				? $.evolve({ tab: "deployments" as const })
				: $.model;
		},
		ClickedFold: ($) => $.evolve({ isFolded: (isFolded) => !isFolded }),
		ClickedService: ($, { serviceId }) =>
			$.emit(ServiceDrawerEvents.Selected({ serviceId })),
		SelectedTab: ($, { tab, serviceId }) =>
			$.evolve({ tab, isFolded: false, deploymentId: null }).emit(
				ServiceDrawerEvents.Selected({ serviceId }),
			),
		ClickedDeployment: ($, { deploymentId, serviceId }) =>
			$.evolve({ deploymentId }).emit(
				ServiceDrawerEvents.Selected({ serviceId }),
			),
		ClickedRedeploy: ($, { serviceId }) =>
			$.evolve({ tab: "deployments" as const, deploymentId: null }).emit(
				ServiceDrawerEvents.RequestedRedeploy({ serviceId }),
			),
		ClickedDelete: ($, { serviceId }) =>
			$.emit(ServiceDrawerEvents.RequestedDelete({ serviceId })),
		ClickedCancel: ($, { deploymentId }) =>
			$.run(
				CancelDeployment.make({ deploymentId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: () => Component.noop,
					}),
				),
			),
		ClickedRawEditor: ($) =>
			$.evolve({ isRawEditor: (isRawEditor) => !isRawEditor }),
	},
	view: (h, model) => {
		const { services, selectedServiceId, isPreview, organizationId, servers } =
			h.props;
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
												!service.isServerOffline &&
												StatusDot(h, { status: "online", class: "ml-auto" }),
										),
							),
						),
				);
		}

		const deployment = shown.deployment;
		const tabs = getTabs(shown);
		const tab = getTab(shown, model.tab);
		const deployments = AsyncResult.isSuccess(h.queries.deployments)
			? h.queries.deployments.value
			: [deployment];
		const lines = AsyncResult.isSuccess(h.queries.logs)
			? h.queries.logs.value
			: [];
		const domain = getServiceDomain(shown);
		const selected = getLoggedDeployment(
			deployments,
			deployment,
			tab,
			model.deploymentId,
		);
		const serverWait = getServerWait(shown, selected, servers);

		return DrawerTabs(h, {
			props: {
				value: tab,
				tabs: tabs.map((value) => ({ value })),
			},
			onEmit: {
				Selected: ({ value }) =>
					ServiceDrawerMessage.SelectedTab({
						tab: value,
						serviceId: shown.id,
					}),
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
								domain !== null &&
									ButtonLink(h, {
										href: `https://${domain}`,
										variant: "outline",
										size: "sm",
									})
										.attrs({
											target: "_blank",
											rel: "noreferrer",
											"aria-label": "Open site",
										})
										.children(
											h.span("Open site"),
											Icon(h, { icon: ArrowUpRight }),
										),
								tab === "query" &&
									ButtonLink(h, {
										href: AppRoute.Database.href({
											params: { id: h.props.projectId, serviceId: shown.id },
										}),
										variant: "ghost",
										size: "icon",
									})
										.attrs({
											"aria-label": "Open full page",
											title: "Open full page",
										})
										.children(Icon(h, { icon: Maximize2 })),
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
									Deployments(h, {
										deployments,
										selected,
										lines,
										serverWait,
										picker: [
											serverWait === "needed" &&
												ServerPicker(h, {
													key: "server-picker",
													props: { organizationId },
												}),
										],
										onPressDeployment: (deploymentId) =>
											ServiceDrawerMessage.ClickedDeployment({
												deploymentId,
												serviceId: shown.id,
											}),
									}),
								),
								tabs.includes("connect") &&
									parts
										.panel({ element: h.div, value: "connect" })
										?.children(Connect(h, { service: shown })),
								shown.source._tag === "Database" &&
									parts.panel({ element: h.div, value: "query" })?.children(
										QueryConsole(h, {
											key: `query-${shown.id}`,
											props: {
												serviceId: shown.id,
												engine: shown.source.engine,
												opened: null,
											},
										}),
									),
								tabs.includes("users") &&
									parts.panel({ element: h.div, value: "users" })?.children(
										DatabaseUsers(h, {
											key: `users-${shown.id}`,
											props: { serviceId: shown.id },
										}),
									),
								tabs.includes("extensions") &&
									parts
										.panel({ element: h.div, value: "extensions" })
										?.children(
											Extensions(h, {
												key: `extensions-${shown.id}`,
												props: { serviceId: shown.id },
											}),
										),
								parts.panel({ element: h.div, value: "logs" })?.children(
									Log(h, {
										lines: lines.filter(({ phase }) => phase === "start"),
									}),
								),
								tabs.includes("variables") &&
									parts.panel({ element: h.div, value: "variables" })?.children(
										model.isRawEditor
											? RawVariables(h, {
													key: `raw-variables-${shown.id}`,
													props: { serviceId: shown.id },
													onEmit: {
														RequestedList: () =>
															ServiceDrawerMessage.ClickedRawEditor(),
													},
												})
											: Variables(h, {
													key: `variables-${shown.id}`,
													props: { serviceId: shown.id },
													onEmit: {
														RequestedRawEditor: () =>
															ServiceDrawerMessage.ClickedRawEditor(),
													},
												}),
									),
								parts.panel({ element: h.div, value: "settings" })?.children(
									SettingsForm(h, {
										key: `settings-${shown.id}`,
										props: { service: shown },
										onEmit: {
											RequestedDelete: () =>
												ServiceDrawerMessage.ClickedDelete({
													serviceId: shown.id,
												}),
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
								tabs.includes("ports") &&
									parts.panel({ element: h.div, value: "ports" })?.children(
										Ports(h, {
											key: `ports-${shown.id}`,
											props: { service: shown },
										}),
									),
							),
					),
		});
	},
});

export const ServiceDrawer = ServiceDrawerNoDeps.pipe(
	Component.provide([
		WatchDeployments.layer,
		WatchDeploymentLogs.layer,
		CancelDeployment.layer,
	]),
);
