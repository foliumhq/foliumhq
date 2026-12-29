import type { ProjectStatus } from "@foliumhq/api/project";
import {
	StatusDot,
	type StatusDotProps,
} from "@foliumhq/ui/components/status-dot";
import type { Html } from "effect/ui/html";

const dots: Record<ProjectStatus, StatusDotProps> = {
	idle: { status: "idle", label: "Not deployed" },
	deploying: { status: "pending", label: "Deploying" },
	live: { status: "online", label: "Live" },
	failed: { status: "failed", label: "Failed" },
};

export type ProjectDotProps = {
	status: ProjectStatus;
};

export function ProjectDot<M>(h: Html.H<M>, { status }: ProjectDotProps) {
	return StatusDot(h, dots[status]);
}
