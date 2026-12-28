import type { Deployment, Phase } from "@foliumhq/api/deployment";
import { DateTime } from "effect";
import type { deployments, StoredPhase } from "../db/deploy-tables";

const toDateTime = (millis: number | null) =>
	millis === null ? null : DateTime.makeUnsafe(millis);

const toPhase = (phase: StoredPhase): Phase => ({
	...phase,
	startedAt: toDateTime(phase.startedAt),
	finishedAt: toDateTime(phase.finishedAt),
});

export const toDeployment = (
	row: typeof deployments.$inferSelect,
): Deployment => ({
	...row,
	status: row.status === "replaced" ? "cancelled" : row.status,
	build: toPhase(row.build),
	deploy: toPhase(row.deploy),
	start: toPhase(row.start),
	createdAt: DateTime.fromDateUnsafe(row.createdAt),
});
