import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import type { Html } from "effect/ui/html";
import type { Rollout } from "#domain/deployments/rollout";
import type { Placement } from "#domain/projects/placement";
import { serviceIcons } from "./service-icons";

export const Feed = Schema.Literals(["deployments", "logs"]);
export type Feed = typeof Feed.Type;

export type ActivityFeedProps<M> = {
	placements: ReadonlyArray<Placement>;
	recentServiceIds: ReadonlyArray<string>;
	rollout: Rollout | null;
	feed: Feed;
	isFolded: boolean;
	onPressEntry: (key: string) => M;
};

export function ActivityFeed<M>(
	h: Html.H<M>,
	{
		placements,
		recentServiceIds,
		rollout,
		feed,
		isFolded,
		onPressEntry,
	}: ActivityFeedProps<M>,
) {
	const entries = recentServiceIds.flatMap((id) =>
		placements.filter(
			({ service, isReplica }) => service.id === id && !isReplica,
		),
	);

	return h.div
		.id("activity")
		.class("activity")
		.attr("inert", isFolded ? "" : undefined)
		.children(
			entries.map(({ key, service }) => {
				const isRollingOut = rollout?.serviceId === service.id;
				const isUpdating = isRollingOut && rollout.status !== "live";
				const lastLog = isRollingOut
					? rollout.steps[rollout.currentStep]?.label
					: service.lastLog;

				return h.button
					.key(`${feed}-${key}`)
					.class("entry", feed === "logs" && "log")
					.attr("type", "button")
					.on("click", onPressEntry(key))
					.children(
						h.span
							.class("entry-service")
							.children(
								Icon(h, { icon: serviceIcons[service.kind] }),
								service.name,
							),
						feed === "logs" && h.code.class("entry-subject").children(lastLog),
						feed === "deployments" && [
							h.code
								.class("entry-commit")
								.children(service.latestDeployment.commit),
							h.span
								.class("entry-subject")
								.children(service.latestDeployment.message),
							h.span
								.class("entry-state")
								.children(
									StatusDot(h, { status: isUpdating ? "pending" : "online" }),
									isUpdating ? "Updating" : "Live",
								),
						],
						h.span
							.class("entry-age")
							.children(
								isRollingOut ? "Just now" : service.latestDeployment.age,
							),
					);
			}),
		);
}
