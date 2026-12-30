import type { Deployment, LogLine } from "@foliumhq/api/deployment";
import {
	getPhaseDuration,
	getPhaseStatus,
	phaseNames,
} from "@foliumhq/api/service-status";
import type { Html } from "effect/ui/html";
import { Log } from "./log";

const phaseLabels = { build: "Build", deploy: "Deploy", start: "Start" };

export type DeploymentLogProps = {
	deployment: Deployment;
	lines: ReadonlyArray<LogLine>;
};

export function DeploymentLog<M>(
	h: Html.H<M>,
	{ deployment, lines }: DeploymentLogProps,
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
				deployment.commit !== null &&
					h.p
						.class("deployment-commit")
						.children(
							h.code(deployment.commit.sha.slice(0, 7)),
							deployment.commit.message,
						),
			),
			Log(h, {
				lines,
				error:
					deployment.error === null
						? null
						: { at: failedAt ?? deployment.createdAt, text: deployment.error },
			}),
		);
}
