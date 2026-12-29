import type { Deployment, Phase } from "@foliumhq/api/deployment";
import { DateTime } from "effect";
import type { deployments, servers, StoredPhase } from "../db/deploy-tables";

const toDateTime = (millis: number | null) =>
	millis === null ? null : DateTime.makeUnsafe(millis);

const toPhase = (phase: StoredPhase): Phase => ({
	...phase,
	startedAt: toDateTime(phase.startedAt),
	finishedAt: toDateTime(phase.finishedAt),
});

const toServerPhase = (
	phase: StoredPhase,
	server: typeof servers.$inferSelect | null,
): Phase =>
	toPhase(
		phase.where === null || server === null
			? phase
			: { ...phase, where: server.name },
	);

export const toDeployment = (
	row: typeof deployments.$inferSelect,
	server: typeof servers.$inferSelect | null,
): Deployment => ({
	...row,
	status: row.status === "replaced" ? "cancelled" : row.status,
	build: toPhase(row.build),
	deploy: toServerPhase(row.deploy, server),
	start: toServerPhase(row.start, server),
	createdAt: DateTime.fromDateUnsafe(row.createdAt),
});
