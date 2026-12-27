import { Schema } from "effect";

export const RolloutStep = Schema.Struct({
	kind: Schema.Literals(["building", "deploying", "checking", "live"]),
	serverId: Schema.NullOr(Schema.String),
	label: Schema.String,
});
export type RolloutStep = typeof RolloutStep.Type;

export const Rollout = Schema.Struct({
	projectId: Schema.String,
	serviceId: Schema.String,
	commit: Schema.String,
	steps: Schema.Array(RolloutStep),
	currentStep: Schema.Number,
	status: Schema.Literals(["running", "paused", "live"]),
});
export type Rollout = typeof Rollout.Type;

export type ReplicaState = "steady" | "deploying" | "checking" | "live";

export function getReplicaState(
	rollout: Rollout | null,
	serviceId: string,
	serverId: string,
): ReplicaState {
	if (rollout?.serviceId !== serviceId) return "steady";
	const step = rollout.steps[rollout.currentStep];
	if (step?.serverId === serverId) {
		return step.kind === "checking" ? "checking" : "deploying";
	}
	const isDone = rollout.steps
		.slice(0, rollout.currentStep)
		.some((step) => step.serverId === serverId);
	return isDone ? "live" : "steady";
}

export function isRolloutActive(rollout: Rollout | null) {
	return rollout !== null && rollout.status !== "live";
}
