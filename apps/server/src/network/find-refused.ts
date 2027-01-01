import { Reader } from "@foliumhq/live/live";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { Effect } from "effect";
import { installTokens, networkChecks } from "../db/deploy-tables";

export const findRefused = Effect.fn("findRefused")(function* (
	organizationId: string,
) {
	const db = yield* Reader;
	const latest = yield* db
		.selectDistinctOn([networkChecks.tokenHash], {
			id: networkChecks.id,
			name: networkChecks.hostname,
			problem: networkChecks.problem,
		})
		.from(networkChecks)
		.innerJoin(
			installTokens,
			eq(installTokens.tokenHash, networkChecks.tokenHash),
		)
		.where(
			and(
				eq(networkChecks.organizationId, organizationId),
				gt(installTokens.expiresAt, sql`now()`),
			),
		)
		.orderBy(networkChecks.tokenHash, desc(networkChecks.createdAt));
	return latest.flatMap(({ id, name, problem }) =>
		problem === null
			? []
			: [{ id, problem: problem.replace("This server", () => name) }],
	);
});
