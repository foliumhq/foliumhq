import type { Deployment, LogLine } from "@foliumhq/api/deployment";
import { deploymentLabels } from "@foliumhq/api/service-status";
import {
	StatusDot,
	type StatusDotProps,
} from "@foliumhq/ui/components/status-dot";
import { DateTime } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { ServerWait } from "#servers/get-server-wait";
import { DeploymentLog } from "./deployment-log";

const deploymentDots: Record<Deployment["status"], StatusDotProps["status"]> = {
	running: "pending",
	live: "online",
	failed: "failed",
	cancelled: "idle",
	replaced: "idle",
};

export type DeploymentsProps<M, Picker, Failure> = {
	deployments: ReadonlyArray<Deployment>;
	selected: Deployment;
	lines: ReadonlyArray<LogLine>;
	serverWait: ServerWait;
	picker: Picker;
	failure: Failure;
	onPressDeployment: (deploymentId: string) => M;
};

export function Deployments<
	M,
	Picker extends View.Children<M>,
	Failure extends View.Children<M>,
>(
	h: Html.H<M>,
	{
		deployments,
		selected,
		lines,
		serverWait,
		picker,
		failure,
		onPressDeployment,
	}: DeploymentsProps<M, Picker, Failure>,
) {
	return h.div.class("drawer-split").children(
		h.div
			.class("drawer-items")
			.attrs({ role: "group", "aria-label": "Deployments" })
			.children(
				deployments.map(({ id, status, commit, createdAt }) =>
					h.button
						.key(id)
						.attrs({
							type: "button",
							"aria-current": id === selected.id ? "true" : undefined,
						})
						.on("click", onPressDeployment(id))
						.children(
							StatusDot(h, {
								status: deploymentDots[status],
								label: commit === null ? undefined : deploymentLabels[status],
							}),
							h.span(
								commit === null ? deploymentLabels[status] : commit.message,
							),
							h.time(
								DateTime.formatLocal(createdAt, {
									month: "short",
									day: "numeric",
									hour: "2-digit",
									minute: "2-digit",
									hourCycle: "h23",
								}),
							),
						),
				),
			),
		DeploymentLog(h, {
			deployment: selected,
			lines,
			serverWait,
			picker,
			failure,
		}),
	);
}
