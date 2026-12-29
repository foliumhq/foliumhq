import type { Deployment, LogLine } from "@foliumhq/api/deployment";
import {
	getPhaseDuration,
	getPhaseStatus,
	phaseNames,
} from "@foliumhq/api/service-status";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";

const phaseLabels = { build: "Build", deploy: "Deploy", start: "Start" };

export type DeploymentLogProps = {
	deployment: Deployment;
	lines: ReadonlyArray<LogLine>;
};

export function DeploymentLog<M>(
	h: Html.H<M>,
	{ deployment, lines }: DeploymentLogProps,
) {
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
		);
}
