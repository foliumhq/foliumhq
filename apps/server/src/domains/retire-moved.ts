import { Live, Writer } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	eq,
	gt,
	inArray,
	ne,
	notExists,
	or,
	sql,
} from "drizzle-orm";
import { Effect, Layer, Schedule } from "effect";
import { deployments } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";

const newer = aliasedTable(deployments, "newer");

export const retireMoved = Effect.fn("retireMoved")(function* () {
	const db = yield* Writer;
	const unsettled = db
		.select()
		.from(domains)
		.where(
			and(
				eq(domains.serviceId, deployments.serviceId),
				or(
					ne(domains.status, "live"),
					gt(
						domains.publishedAt,
						sql`now() - case when ${domains.isFolium} then interval '6 minutes' else interval '1 hour' end`,
					),
				),
			),
		);
	const moved = yield* db
		.select({ id: deployments.id })
		.from(deployments)
		.innerJoin(
			newer,
			and(
				eq(newer.serviceId, deployments.serviceId),
				eq(newer.status, "live"),
				ne(newer.serverId, deployments.serverId),
				gt(newer.createdAt, deployments.createdAt),
			),
		)
		.where(and(eq(deployments.status, "live"), notExists(unsettled)));
	if (moved.length === 0) return;
	yield* db
		.update(deployments)
		.set({ status: "replaced" })
		.where(
			inArray(
				deployments.id,
				moved.map(({ id }) => id),
			),
		);
});

export const MovedDeployments = Layer.effectDiscard(
	Effect.gen(function* () {
		const live = yield* Live;
		yield* live
			.mutation(retireMoved())
			.pipe(Effect.repeat(Schedule.spaced("30 seconds")), Effect.forkScoped);
	}),
);
