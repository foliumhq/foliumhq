import { Live, Writer } from "@foliumhq/live/live";
import { and, eq, isNotNull } from "drizzle-orm";
import { Clock, Duration, Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { repeatEvery } from "../repeat-every";
import { endPhase } from "./phase";

const failStuck = Effect.fn("failStuck")(function* () {
	const db = yield* Writer;
	const now = yield* Clock.currentTimeMillis;
	const placed = yield* db
		.select()
		.from(deployments)
		.where(
			and(eq(deployments.status, "running"), isNotNull(deployments.serverId)),
		);
	for (const { id, deploy, start } of placed) {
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
	}
});

export const StuckDeployments = repeatEvery(
	"1 minute",
	"StuckDeployments",
	Effect.flatMap(Live, (live) => live.mutation(failStuck())),
);
