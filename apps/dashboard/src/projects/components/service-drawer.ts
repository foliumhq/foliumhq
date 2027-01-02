import { Deployment } from "@foliumhq/api/deployment";
import { type DatabaseEngine, Service } from "@foliumhq/api/project";
import { Server } from "@foliumhq/api/server";
import { getServiceDomain, isDeploying } from "@foliumhq/api/service-status";
import { Button } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { makeTabs } from "effect/ui/kit";
import { ArrowUpRight, ChevronDown, Maximize2 } from "lucide";
import { Connect } from "#databases/components/connect";
import { DatabaseUsers } from "#databases/components/database-users";
import { Extensions } from "#databases/components/extensions";
import { QueryConsole } from "#databases/components/query-console";
import { CancelDeployment } from "#deployments/commands/cancel-deployment";
import { DeploymentFailure } from "#deployments/components/deployment-failure";
import { Deployments } from "#deployments/components/deployments";
import { Log } from "#deployments/components/log";
import { WatchDeploymentLogs } from "#deployments/queries/watch-deployment-logs";
import { WatchDeployments } from "#deployments/queries/watch-deployments";
import { Domains } from "#domains/components/domains";
import { Ports } from "#ports/components/ports";
import { AppRoute } from "#routes";
import { ServerPicker } from "#servers/components/server-picker";
import { getServerWait } from "#servers/get-server-wait";
import { Volumes } from "#volumes/components/volumes";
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
	"volumes",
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
	volumes: "Volumes",
	domains: "Domains",
	ports: "Ports",
	settings: "Settings",
};

const ServiceDrawerMessage = UiSchema.TaggedEnum({
	ChangedService: {},
	ClickedFold: {},
	SelectedTab: { tab: DrawerTab, serviceId: Schema.String },
	ClickedDeployment: { deploymentId: Schema.String, serviceId: Schema.String },
	ClickedRedeploy: { serviceId: Schema.String },
	ClickedDelete: { serviceId: Schema.String },
	ClickedCancel: { deploymentId: Schema.String },
	ClickedRawEditor: {},
	RequestedExpand: {},
});

const ServiceDrawerEvents = UiSchema.TaggedEnum({
	Selected: { serviceId: Schema.String },
	RequestedRedeploy: { serviceId: Schema.String },
	RequestedDelete: { serviceId: Schema.String },
});

const databaseTabs: Record<DatabaseEngine, ReadonlyArray<DrawerTab>> = {
	postgres: ["connect", "query", "users", "extensions"],
	redis: ["connect", "query"],
};

function getTabs({ source, port }: Service): ReadonlyArray<DrawerTab> {
	if (source._tag === "Database") {
		return [...databaseTabs[source.engine], "deployments", "logs", "settings"];
	}
	return port === null
		? ["deployments", "logs", "variables", "volumes", "ports", "settings"]
		: [
				"deployments",
				"logs",
				"variables",
				"volumes",
				"domains",
				"ports",
				"settings",
			];
}

function getTab(service: Service, tab: DrawerTab | null) {
	if (tab !== null && getTabs(service).includes(tab)) return tab;
	return service.source._tag === "Database" && tab === null
		? "connect"
		: "deployments";
}

function getFirstTab(service: Service) {
	return isDeploying(service) ? "deployments" : null;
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
		service: Service,
		deployment: Deployment,
		organizationId: Schema.String,
		projectId: Schema.String,
		projectHandle: Schema.String,
		servers: Schema.NullOr(Schema.Array(Server)),
	}),
	model: Schema.Struct({
		isFolded: Schema.Boolean,
		tab: Schema.NullOr(DrawerTab),
		deploymentId: Schema.NullOr(Schema.String),
		isRawEditor: Schema.Boolean,
		isExpanded: Schema.Boolean,
	}),
	message: ServiceDrawerMessage,
	events: ServiceDrawerEvents,
	queries: {
		deployments: {
			query: WatchDeployments,
			dropPrevious: true,
			args: ({ props }) => ({ serviceId: props.service.id }),
		},
		logs: {
			query: WatchDeploymentLogs,
			dropPrevious: true,
			args: ({ model, props, queries }) => {
				const { id } = getLoggedDeployment(
					AsyncResult.isSuccess(queries.deployments)
						? queries.deployments.value
						: [],
					props.deployment,
					getTab(props.service, model.tab),
					model.deploymentId,
				);
				return { deploymentId: id };
			},
		},
	},
}).make({
	init: ({ props }) => ({
		isFolded: false,
		tab: getFirstTab(props.service),
		deploymentId: null,
		isRawEditor: false,
		isExpanded: false,
	}),
	onPropsChange: ({ service }, previous) =>
		service.id !== previous.service.id
			? ServiceDrawerMessage.ChangedService()
			: undefined,
	update: {
		ChangedService: ($) =>
			$.evolve({ tab: $.model.tab ?? getFirstTab($.props.service) }),
		ClickedFold: ($) =>
			$.evolve({ isFolded: (isFolded) => !isFolded, isExpanded: false }),
		SelectedTab: ($, { tab, serviceId }) =>
			$.evolve({
				tab,
				isFolded: false,
				isExpanded: false,
				deploymentId: null,
			}).emit(ServiceDrawerEvents.Selected({ serviceId })),
		ClickedDeployment: ($, { deploymentId, serviceId }) =>
			$.evolve({ deploymentId }).emit(
				ServiceDrawerEvents.Selected({ serviceId }),
			),
		ClickedRedeploy: ($, { serviceId }) =>
			$.evolve({
				tab: "deployments" as const,
				isExpanded: false,
				deploymentId: null,
			}).emit(ServiceDrawerEvents.RequestedRedeploy({ serviceId })),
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
		RequestedExpand: ($) =>
			$.evolve({ isExpanded: (isExpanded) => !isExpanded }),
	},
	view: (h, model) => {
		const {
			service,
			deployment,
			organizationId,
			projectId,
			projectHandle,
			servers,
		} = h.props;
		const { isFolded, isExpanded } = model;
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

		const tabs = getTabs(service);
		const tab = getTab(service, model.tab);
		const deployments = AsyncResult.isSuccess(h.queries.deployments)
			? h.queries.deployments.value
			: [deployment];
		const lines = AsyncResult.isSuccess(h.queries.logs)
			? h.queries.logs.value
			: [];
		const domain = getServiceDomain(service);
		const selected = getLoggedDeployment(
			deployments,
			deployment,
			tab,
			model.deploymentId,
		);
		const serverWait = getServerWait(service, selected, servers);

		return DrawerTabs(h, {
			props: {
				value: tab,
				tabs: tabs.map((value) => ({ value })),
			},
			onEmit: {
				Selected: ({ value }) =>
					ServiceDrawerMessage.SelectedTab({
						tab: value,
						serviceId: service.id,
					}),
			},
			view: (parts) =>
				parts
					.root(
						h.section.class(
							"drawer",
							isFolded && "folded",
							isExpanded && "expanded",
						),
					)
					.attr("aria-label", service.name)
					.children(
						h.div.class("drawer-bar").children(
							h.h2(Icon(h, { icon: serviceIcons[service.kind] }), service.name),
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
											params: { id: projectId, serviceId: service.id },
										}),
										variant: "ghost",
										size: "icon",
									})
										.attrs({
											"aria-label": "Open full page",
											title: "Open full page",
										})
										.children(Icon(h, { icon: Maximize2 })),
								!isDeploying(service) &&
									Button(h, {
										variant: "outline",
										size: "sm",
										onPress: ServiceDrawerMessage.ClickedRedeploy({
											serviceId: service.id,
										}),
									}).children("Redeploy"),
								isDeploying(service) &&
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
										failure: [
											selected.status === "failed" &&
												DeploymentFailure(h, {
													key: `failure-${selected.id}`,
													props: {
														projectId,
														service: { id: service.id, name: service.name },
														deployment: selected,
														lines,
														isLatest: selected.id === deployment.id,
														projectHandle,
													},
												}),
										],
										onPressDeployment: (deploymentId) =>
											ServiceDrawerMessage.ClickedDeployment({
												deploymentId,
												serviceId: service.id,
											}),
									}),
								),
								tabs.includes("connect") &&
									parts
										.panel({ element: h.div, value: "connect" })
										?.children(Connect(h, { service })),
								service.source._tag === "Database" &&
									parts.panel({ element: h.div, value: "query" })?.children(
										QueryConsole(h, {
											key: `query-${service.id}`,
											props: {
												serviceId: service.id,
												engine: service.source.engine,
												opened: null,
											},
										}),
									),
								tabs.includes("users") &&
									parts.panel({ element: h.div, value: "users" })?.children(
										DatabaseUsers(h, {
											key: `users-${service.id}`,
											props: { serviceId: service.id },
										}),
									),
								tabs.includes("extensions") &&
									parts
										.panel({ element: h.div, value: "extensions" })
										?.children(
											Extensions(h, {
												key: `extensions-${service.id}`,
												props: { serviceId: service.id },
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
													key: `raw-variables-${service.id}`,
													props: { serviceId: service.id },
													onEmit: {
														RequestedList: () =>
															ServiceDrawerMessage.ClickedRawEditor(),
													},
												})
											: Variables(h, {
													key: `variables-${service.id}`,
													props: { serviceId: service.id },
													onEmit: {
														RequestedRawEditor: () =>
															ServiceDrawerMessage.ClickedRawEditor(),
													},
												}),
									),
								parts.panel({ element: h.div, value: "settings" })?.children(
									SettingsForm(h, {
										key: `settings-${service.id}`,
										props: { service },
										onEmit: {
											RequestedDelete: () =>
												ServiceDrawerMessage.ClickedDelete({
													serviceId: service.id,
												}),
										},
									}),
								),
								tabs.includes("volumes") &&
									parts.panel({ element: h.div, value: "volumes" })?.children(
										Volumes(h, {
											key: `volumes-${service.id}-${service.volume?.path}-${service.volume?.isFile}`,
											props: { service, isExpanded },
											onEmit: {
												RequestedExpand: () =>
													ServiceDrawerMessage.RequestedExpand(),
											},
										}),
									),
								tabs.includes("domains") &&
									parts.panel({ element: h.div, value: "domains" })?.children(
										Domains(h, {
											key: `domains-${service.id}`,
											props: { service },
										}),
									),
								tabs.includes("ports") &&
									parts.panel({ element: h.div, value: "ports" })?.children(
										Ports(h, {
											key: `ports-${service.id}`,
											props: { service },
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
