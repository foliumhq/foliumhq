import { Service } from "@foliumhq/api/project";
import {
	getPhaseDuration,
	getPhaseStatus,
	getProgressLabel,
	getServiceStatus,
	isDeploying,
	phaseNames,
} from "@foliumhq/api/service-status";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { DateTime, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronDown, GitCommitHorizontal } from "lucide";
import { serviceIcons } from "#projects/components/canvas/service-icons";
import { CancelDeployment } from "../commands/cancel-deployment";
import { WatchDeploymentLogs } from "../queries/watch-deployment-logs";

const phaseLabels = { build: "Build", deploy: "Deploy", start: "Start" };

const DeploymentsDrawerMessage = UiSchema.TaggedEnum({
	ClickedFold: {},
	ClickedService: { serviceId: Schema.String },
	ClickedCancel: { deploymentId: Schema.String },
});

const DeploymentsDrawerEvents = UiSchema.TaggedEnum({
	Selected: { serviceId: Schema.String },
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

const DeploymentsDrawerNoDeps = Html.component({
	name: "DeploymentsDrawer",
	props: Schema.Struct({
		services: Schema.Array(Service),
		selectedServiceId: Schema.NullOr(Schema.String),
		isPreview: Schema.Boolean,
	}),
	model: Schema.Struct({ isFolded: Schema.Boolean }),
	message: DeploymentsDrawerMessage,
	events: DeploymentsDrawerEvents,
	queries: {
		logs: {
			query: WatchDeploymentLogs,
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
	init: () => ({ isFolded: false }),
	update: {
		ClickedFold: ($) => $.evolve({ isFolded: (isFolded) => !isFolded }),
		ClickedService: ($, { serviceId }) =>
			$.emit(DeploymentsDrawerEvents.Selected({ serviceId })),
		ClickedCancel: ($, { deploymentId }) =>
			$.run(
				CancelDeployment.make({ deploymentId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: () => Component.noop,
					}),
				),
			),
	},
	view: (h, model) => {
		const { services, selectedServiceId, isPreview } = h.props;
		const isFolded = model.isFolded || isPreview;
		const deployed = services.filter(({ deployment }) => deployment !== null);
		const shown = getShown(services, selectedServiceId);
		const deployment = shown?.deployment ?? null;
		const status = shown === undefined ? "idle" : getServiceStatus(shown);
		const lines = AsyncResult.isSuccess(h.queries.logs)
			? h.queries.logs.value
			: [];

		return h.section
			.class("drawer", isFolded && "folded")
			.attr("aria-label", "Deployments")
			.children(
				h.div.class("drawer-bar").children(
					h.h2(Icon(h, { icon: GitCommitHorizontal }), "Deployments"),
					h.span
						.class("drawer-status")
						.attr("role", "status")
						.children(
							shown !== undefined &&
								deployment !== null &&
								isDeploying(shown) &&
								`${shown.name}: ${getProgressLabel(deployment, status)}`,
						),
					shown !== undefined &&
						deployment !== null &&
						isDeploying(shown) &&
						Button(h, {
							variant: "ghost",
							size: "none",
							class: "h-[34px] text-[13px]",
							onPress: DeploymentsDrawerMessage.ClickedCancel({
								deploymentId: deployment.id,
							}),
						}).children("Cancel"),
					Button(h, {
						variant: "ghost",
						size: "none",
						class: "fold",
						onPress: DeploymentsDrawerMessage.ClickedFold(),
					})
						.attrs({
							"aria-label": isFolded ? "Show deployments" : "Hide deployments",
							"aria-expanded": `${!isFolded}`,
						})
						.children(Icon(h, { icon: ChevronDown })),
				),
				h.div
					.class("drawer-body", shown === undefined && "idle")
					.attr("inert", isFolded ? "" : undefined)
					.children(
						h.div.class("drawer-list").children(
							deployed.map((service) =>
								h.button
									.key(service.id)
									.class("drawer-row")
									.attrs({
										type: "button",
										"aria-pressed": `${service.id === shown?.id}`,
									})
									.on(
										"click",
										DeploymentsDrawerMessage.ClickedService({
											serviceId: service.id,
										}),
									)
									.children(
										Icon(h, { icon: serviceIcons[service.kind] }),
										service.name,
										h.code(service.deployment?.commit?.sha.slice(0, 7)),
										h.span
											.class("drawer-message")
											.children(service.deployment?.commit?.message),
										isDeploying(service) &&
											StatusDot(h, { status: "pending", class: "ml-auto" }),
										getServiceStatus(service) === "live" &&
											StatusDot(h, { status: "online", class: "ml-auto" }),
									),
							),
						),
						shown !== undefined &&
							deployment !== null &&
							h.div
								.key(deployment.id)
								.class("drawer-detail")
								.children(
									h.p
										.class("drawer-commit")
										.children(
											deployment.commit === null
												? shown.name
												: deployment.commit.message,
										),
									h.ol.class("phases").children(
										phaseNames.map((name) => {
											const phase = deployment[name];
											const status = getPhaseStatus(deployment, name);
											return h.li
												.key(name)
												.attr("data-status", status)
												.children(
													h.i,
													phaseLabels[name],
													h.small(
														status === "waiting"
															? `Waiting for ${phase.where ?? "a server"}`
															: phase.where,
													),
													h.time(getPhaseDuration(phase)),
												);
										}),
									),
									h.ol
										.class("log")
										.attr("aria-label", "Log")
										.children(
											lines.toReversed().map(({ line, at, text }) =>
												h.li.key(`${line}`).children(
													h.time(
														DateTime.formatLocal(at, {
															hour: "2-digit",
															minute: "2-digit",
															second: "2-digit",
															hourCycle: "h23",
														}),
													),
													text,
												),
											),
										),
								),
					),
			);
	},
});

export const DeploymentsDrawer = DeploymentsDrawerNoDeps.pipe(
	Component.provide([WatchDeploymentLogs.layer, CancelDeployment.layer]),
);
