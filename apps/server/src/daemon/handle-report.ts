import { Writer } from "@foliumhq/live/live";
import { and, eq, ne, sql } from "drizzle-orm";
import { Effect } from "effect";
import {
	deploymentLogs,
	deployments,
	serverHeartbeats,
	servers,
} from "../db/deploy-tables";
import { beginPhase, endPhase } from "../deployments/phase";
import { placeDeployments } from "../deployments/place-deployments";
import type { Report } from "./protocol";

const findRunning = Effect.fn("findRunning")(function* (
	serverId: string,
	deploymentId: string,
) {
	const db = yield* Writer;
	return yield* db
		.select()
		.from(deployments)
		.where(
			and(
				eq(deployments.id, deploymentId),
				eq(deployments.serverId, serverId),
				eq(deployments.status, "running"),
			),
		);
});

const saveLoad = Effect.fn("saveLoad")(function* (
	serverId: string,
	freePercent: number,
) {
	const db = yield* Writer;
	yield* db
		.insert(serverHeartbeats)
		.values({ serverId })
		.onConflictDoUpdate({
			target: serverHeartbeats.serverId,
			set: { seenAt: sql`now()` },
		});
	const [server] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serverId));
	if (server === undefined) return;

	const hasMoved = Math.abs(server.freePercent - freePercent) >= 5;
	if (server.status === "online" && !hasMoved) return;
	yield* db
		.update(servers)
		.set({ status: "online", freePercent })
		.where(eq(servers.id, serverId));
	if (server.status !== "online") {
		yield* placeDeployments(server.organizationId);
	}
});

export const handleReport = Effect.fn("handleReport")(function* (
	serverId: string,
	report: Report,
) {
	const db = yield* Writer;
	if (report._tag === "Load") {
		return yield* saveLoad(serverId, report.freePercent);
	}

	const { deploymentId } = report;
	for (const running of yield* findRunning(serverId, deploymentId)) {
		const { serviceId, deploy, start } = running;
		const update = (values: Partial<typeof deployments.$inferInsert>) =>
			db
				.update(deployments)
				.set(values)
				.where(eq(deployments.id, deploymentId));

		if (report._tag === "Log") {
			const { phase, text } = report;
			yield* db.insert(deploymentLogs).values({ deploymentId, phase, text });
			continue;
		}
		if (report._tag === "Failed") {
			const { error } = report;
			const isStarting = start.status === "running";
			yield* update({
				status: "failed",
				error,
				...(isStarting
					? { start: yield* endPhase(start, "failed") }
					: { deploy: yield* endPhase(deploy, "failed") }),
			});
			continue;
		}
		if (report.step === "starting" && start.status === "pending") {
			yield* update({
				deploy: yield* endPhase(deploy, "done"),
				start: yield* beginPhase(deploy.where ?? ""),
			});
		}
		if (report.step === "live") {
			yield* update({ status: "live", start: yield* endPhase(start, "done") });
			yield* db
				.update(deployments)
				.set({ status: "replaced" })
				.where(
					and(
						eq(deployments.serviceId, serviceId),
						eq(deployments.status, "live"),
						ne(deployments.id, deploymentId),
					),
				);
		}
	}
});
