import { Live, Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { repeatEvery } from "../repeat-every";
import { endPhase } from "./phase";
import { placeDeployments } from "./place-deployments";

const failStuck = Effect.fn("failStuck")(function* () {
	const db = yield* Writer;
	const now = yield* Clock.currentTimeMillis;
	const placed = yield* db
		.select()
		.from(deployments)
		.innerJoin(servers, eq(servers.id, deployments.serverId))
		.where(eq(deployments.status, "running"));
	const organizationIds = new Set<string>();
	for (const { deployments: deployment, servers: server } of placed) {
		const { id, deploy, start } = deployment;
		const isStarting = start.status === "running";
		const { startedAt, where } = isStarting ? start : deploy;
		if (now - (startedAt ?? now) < Duration.toMillis("1 hour")) continue;
		yield* db
			.update(deployments)
			.set({
				status: "failed",
				error: `${where} didn’t finish in an hour. Redeploy to try again`,
				...(isStarting
					? { start: yield* endPhase(start, "failed") }
					: { deploy: yield* endPhase(deploy, "failed") }),
			})
			.where(eq(deployments.id, id));
		organizationIds.add(server.organizationId);
	}
	for (const id of organizationIds) yield* placeDeployments(id);
});

export const StuckDeployments = repeatEvery(
	"1 minute",
	"StuckDeployments",
	Effect.flatMap(Live, (live) => live.mutation(failStuck())),
);
