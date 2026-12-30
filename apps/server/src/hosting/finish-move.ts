import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { Report } from "../daemon/protocol";
import { deployments } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { services } from "../db/project-tables";
import { inSevenDays, stopDeployments } from "../deletion/delete-services";
import { redeployAffected } from "../deployments/redeploy-affected";
import { databases } from "../projects/databases";
import { findProjectServices } from "../projects/prepare-service";

export const LEAVING = "-leaving";

const isCopying = inArray(hostings.status, ["copying", "cancelling"]);

export const failGateway = Effect.fn("failGateway")(function* (
	deploymentId: string,
	error: string,
) {
	const db = yield* Writer;
	yield* db
		.update(hostings)
		.set({ status: "failed", error, gatewayDeploymentId: null })
		.where(and(eq(hostings.gatewayDeploymentId, deploymentId), isCopying));
});

const stopOldDatabase = Effect.fn("stopOldDatabase")(function* (
	moveId: string,
) {
	const db = yield* Writer;
	const left = yield* db
		.update(hostings)
		.set({ status: "live", gatewayDeploymentId: null })
		.where(and(eq(hostings.moveId, moveId), eq(hostings.status, "leaving")))
		.returning();
	for (const { serviceId } of left) {
		yield* stopDeployments(eq(deployments.serviceId, serviceId));
	}
});

export const finishMove = Effect.fn("finishMove")(function* (
	serverId: string,
	report: Extract<Report, { jobId: string }>,
) {
	const db = yield* Writer;
	const [leaving] = yield* db
		.select()
		.from(hostings)
		.where(
			and(
				eq(hostings.oldServerId, serverId),
				eq(hostings.status, "leaving"),
				eq(hostings.moveId, report.jobId.replace(LEAVING, "")),
			),
		);
	if (leaving !== undefined && report._tag === "JobDone") {
		return yield* stopOldDatabase(leaving.moveId);
	}
	const [moving] = yield* db
		.select()
		.from(hostings)
		.innerJoin(services, eq(services.id, hostings.serviceId))
		.where(
			and(
				eq(hostings.moveId, report.jobId),
				eq(hostings.oldServerId, serverId),
				isCopying,
			),
		);
	if (moving === undefined) return;
	const { hostings: hosting, services: service } = moving;
	const isMoving = eq(hostings.serviceId, service.id);

	if (report._tag === "JobFailed") {
		yield* db
			.update(hostings)
			.set({
				status: "failed",
				error: hosting.status === "cancelling" ? null : report.error,
			})
			.where(isMoving);
		return;
	}
	if (hosting.connectionUrl === null) return;

	const before = yield* findProjectServices(service.projectId);
	yield* db
		.update(services)
		.set({
			serverIds: [],
			volumePath: null,
			environment: {
				...service.environment,
				[databases.postgres.urlVariable]: hosting.connectionUrl,
			},
		})
		.where(eq(services.id, service.id));
	yield* db
		.update(hostings)
		.set({
			status: "switching",
			oldCopyUntil: inSevenDays,
			updatedAt: sql`now()`,
		})
		.where(isMoving);
	const after = yield* findProjectServices(service.projectId);
	const appIds = yield* redeployAffected(before, after, service.id);
	yield* db.update(hostings).set({ appIds }).where(isMoving);
});
