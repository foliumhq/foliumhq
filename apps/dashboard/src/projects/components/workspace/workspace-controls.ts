import { Button } from "@foliumhq/ui/components/button";
import { Icon, type IconNode } from "@foliumhq/ui/components/icon";
import { Progress } from "@foliumhq/ui/components/progress";
import { ToggleGroup } from "@foliumhq/ui/components/toggle-group";
import type { Html } from "effect/ui/html";
import {
	ChevronRight,
	GitCommitHorizontal,
	Pause,
	Play,
	Terminal,
} from "lucide";
import { isRolloutActive, type Rollout } from "#domain/deployments/rollout";
import type { Project } from "#domain/projects/project";
import type { Feed } from "./activity-feed";
import { RolloutStatus } from "./rollout-status";

const playControls: Record<
	Rollout["status"] | "idle",
	{ label: string; icon: IconNode }
> = {
	idle: { label: "Simulate deploy", icon: Play },
	running: { label: "Pause", icon: Pause },
	paused: { label: "Resume", icon: Play },
	live: { label: "Replay", icon: Play },
};

export type WorkspaceControlsProps<M> = {
	project: Project;
	rollout: Rollout | null;
	feed: Feed;
	isActivityFolded: boolean;
	hasStartFailed: boolean;
	onSelectFeed: (feed: Feed) => M;
	onToggleActivity: M;
	onPlay: M;
	onStop: M;
};

export function WorkspaceControls<M>(
	h: Html.H<M>,
	{
		project,
		rollout,
		feed,
		isActivityFolded,
		hasStartFailed,
		onSelectFeed,
		onToggleActivity,
		onPlay,
		onStop,
	}: WorkspaceControlsProps<M>,
) {
	const play = playControls[rollout?.status ?? "idle"];

	return h.div.class("workspace-controls").children(
		Progress(h, {
			key: "rollout",
			label: "Deployment progress",
			class: "rollout-progress",
			value: rollout === null ? 0 : rollout.currentStep + 1,
			max: rollout?.steps.length ?? 1,
		}),
		ToggleGroup(h, {
			key: "feed",
			label: "Activity",
			variant: "underline",
			class: "feeds",
			value: feed,
			options: [
				{
					value: "deployments",
					label: "Deployments",
					icon: GitCommitHorizontal,
				},
				{ value: "logs", label: "Logs", icon: Terminal },
			],
			onSelect: onSelectFeed,
		}),
		RolloutStatus(h, { project, rollout, hasStartFailed }),
		isRolloutActive(rollout) &&
			Button(h, {
				variant: "ghost",
				size: "none",
				class: "h-[34px] text-card-foreground",
				onPress: onStop,
			})
				.key("stop")
				.children("Stop"),
		Button(h, {
			variant: "outline",
			size: "sm",
			class: "play",
			onPress: onPlay,
		})
			.key("play")
			.children(Icon(h, { icon: play.icon }), play.label),
		Button(h, {
			variant: "ghost",
			size: "none",
			class: "fold-activity",
			onPress: onToggleActivity,
		})
			.key("fold")
			.attrs({
				"aria-label": isActivityFolded ? "Show activity" : "Hide activity",
				"aria-expanded": `${!isActivityFolded}`,
				"aria-controls": "activity",
			})
			.children(Icon(h, { icon: ChevronRight })),
	);
}
