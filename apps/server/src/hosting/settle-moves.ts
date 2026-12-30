import { Live, Writer } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { services } from "../db/project-tables";
import { findProjectServices } from "../projects/prepare-service";
import { findReferenced } from "../projects/resolve-variables";
import { repeatEvery } from "../repeat-every";

export const leaveOldDatabases = Effect.fn("leaveOldDatabases")(function* () {
	const db = yield* Writer;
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
		const project = yield* findProjectServices(service.projectId);
		const userIds = project
			.filter((other) =>
				findReferenced(other, project).some(({ id }) => id === service.id),
			)
			.map(({ id }) => id);
		const live = yield* db
			.select()
			.from(deployments)
			.where(
				and(
					inArray(deployments.serviceId, userIds),
					eq(deployments.status, "live"),
				),
			);
		if (live.some(({ createdAt }) => createdAt < hosting.updatedAt)) continue;
		yield* db
			.update(hostings)
			.set({ status: "leaving" })
			.where(eq(hostings.serviceId, service.id));
	}
});

export const DatabaseMoves = repeatEvery(
	"5 seconds",
	"DatabaseMoves",
	Effect.flatMap(Live, (live) => live.mutation(leaveOldDatabases())),
);
