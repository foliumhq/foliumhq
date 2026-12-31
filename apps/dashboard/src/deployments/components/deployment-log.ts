import type { Deployment, LogLine, Phase } from "@foliumhq/api/deployment";
import {
	getPhaseDuration,
	getPhaseStatus,
	type PhaseName,
	phaseNames,
} from "@foliumhq/api/service-status";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { ServerWait } from "#servers/get-server-wait";
import { serverStatuses } from "#servers/server-statuses";
import { Log } from "./log";
import { PhaseProgress } from "./phase-progress";

const phaseLabels = { build: "Build", deploy: "Deploy", start: "Start" };

export type DeploymentLogProps<Picker> = {
	deployment: Deployment;
	lines: ReadonlyArray<LogLine>;
	serverWait: ServerWait;
	picker: Picker;
};

function getStatus(
	deployment: Deployment,
	name: PhaseName,
	serverWait: ServerWait,
) {
	if (name !== "deploy" || serverWait === null) {
		return getPhaseStatus(deployment, name);
	}
	return serverWait === "needed" ? "stuck" : "waiting";
}

function getWait(where: string | null, serverWait: ServerWait) {
	if (serverWait === "needed") return "Needs a server";
	if (serverWait === null) return `Waiting for ${where ?? "a server"}`;
	return `${serverStatuses[serverWait.status]} ${serverWait.name}`;
}

function getWhere(
	{ where }: Phase,
	name: PhaseName,
	status: ReturnType<typeof getStatus>,
	serverWait: ServerWait,
) {
	if (name === "build") return null;
	return status === "waiting" || status === "stuck"
		? getWait(where, serverWait)
		: where;
}

export function DeploymentLog<M, Picker extends View.Children<M>>(
	h: Html.H<M>,
	{ deployment, lines, serverWait, picker }: DeploymentLogProps<Picker>,
) {
	const failedAt = phaseNames
		.map((name) => deployment[name].finishedAt)
		.findLast((finishedAt) => finishedAt !== null);
	return h.div
		.key(deployment.id)
		.class("deployment")
		.children(
			h.div.class("deployment-summary").children(
				h.ol.class("phases").children(
					phaseNames.map((name) => {
						const phase = deployment[name];
						const status = getStatus(deployment, name, serverWait);
						return h.li
							.key(name)
							.attr("data-status", status)
							.children(
								h.i,
								phaseLabels[name],
								h.small(getWhere(phase, name, status, serverWait)),
								status === "running" &&
									phase.received !== undefined &&
									PhaseProgress(h, phase.received),
								h.time(getPhaseDuration(phase)),
							);
					}),
				),
				deployment.commit !== null &&
					h.p
						.class("deployment-commit")
						.children(
							h.code(deployment.commit.sha.slice(0, 7)),
							deployment.commit.message,
						),
			),
			h.div.class("deployment-split").children(
				Log(h, {
					lines,
					error:
						deployment.error === null
							? null
							: {
									at: failedAt ?? deployment.createdAt,
									text: deployment.error,
								},
				}),
				...picker,
			),
		);
}
