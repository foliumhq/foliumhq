import { Live, Writer } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	eq,
	gte,
	inArray,
	isNull,
	lt,
	notInArray,
	or,
} from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { services } from "../db/project-tables";
import { repeatEvery } from "../repeat-every";

const newer = aliasedTable(deployments, "newer");

const failAbandoned = Effect.fn("failAbandoned")(function* () {
	const db = yield* Writer;
	const abandoned = yield* db
		.select({ serviceId: hostings.serviceId })
		.from(hostings)
		.leftJoin(deployments, eq(deployments.id, hostings.gatewayDeploymentId))
		.where(
			and(
				inArray(hostings.status, ["copying", "cancelling"]),
				or(
					isNull(deployments.id),
					notInArray(deployments.status, ["running", "live"]),
				),
			),
		);
	yield* db
		.update(hostings)
		.set({ status: "failed", error: null, gatewayDeploymentId: null })
		.where(
			inArray(
				hostings.serviceId,
				abandoned.map(({ serviceId }) => serviceId),
			),
		);
});

export const settleMoves = Effect.fn("settleMoves")(function* () {
	const db = yield* Writer;
	yield* failAbandoned();
	const moved = yield* db
		.select()
		.from(hostings)
		.innerJoin(services, eq(services.id, hostings.serviceId))
		.leftJoin(deployments, eq(deployments.id, hostings.gatewayDeploymentId))
		.where(inArray(hostings.status, ["switching", "leaving"]));
	for (const {
		hostings: hosting,
		services: service,
		deployments: old,
	} of moved) {
		if (old?.status !== "live") {
			yield* db
				.update(hostings)
				.set({ status: "live", gatewayDeploymentId: null })
				.where(eq(hostings.serviceId, service.id));
			continue;
		}
		if (hosting.status === "leaving") continue;
		const outdated = yield* db
			.select({ id: deployments.id })
			.from(deployments)
			.innerJoin(newer, eq(newer.serviceId, deployments.serviceId))
			.innerJoin(services, eq(services.id, deployments.serviceId))
			.where(
				and(
					eq(services.projectId, service.projectId),
					eq(deployments.status, "live"),
					lt(deployments.createdAt, hosting.updatedAt),
					gte(newer.createdAt, hosting.updatedAt),
				),
			);
		if (outdated.length > 0) continue;
		yield* db
			.update(hostings)
			.set({ status: "leaving" })
			.where(eq(hostings.serviceId, service.id));
	}
});

export const DatabaseMoves = repeatEvery(
	"5 seconds",
	"DatabaseMoves",
	Effect.flatMap(Live, (live) => live.mutation(settleMoves())),
);
