import { Icon } from "@foliumhq/ui/components/icon";
import type { Html } from "effect/ui/html";
import { GitBranch } from "lucide";
import type { Rollout } from "#domain/deployments/rollout";
import type { Project } from "#domain/projects/project";

export type RolloutStatusProps = {
	project: Project;
	rollout: Rollout | null;
	hasStartFailed: boolean;
};

export function RolloutStatus<M>(
	h: Html.H<M>,
	{ project, rollout, hasStartFailed }: RolloutStatusProps,
) {
	const status = h.span.class("rollout-status").attr("role", "status");

	if (hasStartFailed) return status.children("Couldn’t start the deployment");
	if (rollout !== null) {
		return status.children(rollout.steps[rollout.currentStep]?.label);
	}
	return status.children(
		Icon(h, { icon: GitBranch }),
		h.span(project.branch),
		h.code(project.latestDeployment.commit),
		project.latestDeployment.message,
	);
}
