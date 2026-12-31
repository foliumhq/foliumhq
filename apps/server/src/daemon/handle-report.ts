import { Writer } from "@foliumhq/live/live";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import {
	deploymentLogs,
	deployments,
	serverHeartbeats,
	servers,
	volumeRemovals,
} from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { beginPhase, endPhase } from "../deployments/phase";
import { placeDeployments } from "../deployments/place-deployments";
import { redeployAffected } from "../deployments/redeploy-affected";
import { failDomains } from "../domains/fail-domains";
import { publishFirstDeploy, publishService } from "../domains/publish-service";
import { findProjectServices } from "../projects/prepare-service";
import type { Report } from "./protocol";
import { saveMesh } from "./save-mesh";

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

const placeWaiting = Effect.fn("placeWaiting")(function* (serverId: string) {
	const db = yield* Writer;
	const [server] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serverId));
	if (server !== undefined) yield* placeDeployments(server.organizationId);
});

const updateUsers = Effect.fn("updateUsers")(function* (
	serviceId: string,
	port: number | null,
) {
	const db = yield* Writer;
	const [service] = yield* db
		.select()
		.from(services)
		.where(eq(services.id, serviceId));
	if (service === undefined) return;
	const before = yield* findProjectServices(service.projectId);
	if (port !== null) {
		yield* db.update(services).set({ port }).where(eq(services.id, serviceId));
	}
	const after = yield* findProjectServices(service.projectId);
	yield* redeployAffected(before, after, serviceId);
});

const saveAddress = Effect.fn("saveAddress")(function* (
	serverId: string,
	address: string,
) {
	const db = yield* Writer;
	yield* db
		.update(servers)
		.set({ address })
		.where(
			and(
				eq(servers.id, serverId),
				or(isNull(servers.address), ne(servers.address, address)),
			),
		);
});

export const handleReport = Effect.fn("handleReport")(function* (
	serverId: string,
	report: Exclude<Report, { _tag: "AppLogs" }>,
) {
	const db = yield* Writer;
	const [active] = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(and(eq(servers.id, serverId), isNull(servers.purgeAt)));
	if (active === undefined) return;

	if (report._tag === "Load") {
		return yield* saveLoad(serverId, report.freePercent);
	}

	if (report._tag === "Address") {
		return yield* saveAddress(serverId, report.address);
	}
	if (report._tag === "ClosestRelay") {
		yield* db
			.update(servers)
			.set({ closestRelay: report.address })
			.where(eq(servers.id, serverId));
		return;
	}
	if (report._tag === "Mesh") {
		const { publicKey: meshKey, localAddress } = report;
		return yield* saveMesh(serverId, { meshKey, localAddress });
	}
	if (report._tag === "PortsTaken") return yield* failDomains(serverId);
	if (report._tag === "VolumeRemoved") {
		yield* db
			.delete(volumeRemovals)
			.where(
				and(
					eq(volumeRemovals.serviceId, report.serviceId),
					eq(volumeRemovals.serverId, serverId),
				),
			);
		return;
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
		if (report._tag === "Received") {
			const { megabytes, totalMegabytes } = report;
			yield* update({
				deploy: { ...deploy, received: { megabytes, totalMegabytes } },
			});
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
			yield* placeWaiting(serverId);
			continue;
		}
		if (report.step === "pulling") {
			yield* publishFirstDeploy(serviceId, serverId);
		}
		if (report.step === "starting" && start.status === "pending") {
			yield* update({
				deploy: yield* endPhase(deploy, "done"),
				start: yield* beginPhase(deploy.where ?? ""),
			});
		}
		if (report.step === "live") {
			yield* update({
				status: "live",
				start: yield* endPhase(start, "done"),
				internalPort: report.internalPort,
			});
			yield* updateUsers(serviceId, running.port);
			const { hasAddress } = yield* publishService(serviceId, serverId);
			yield* db
				.update(deployments)
				.set({ status: "replaced" })
				.where(
					and(
						eq(deployments.serviceId, serviceId),
						eq(deployments.status, "live"),
						hasAddress ? eq(deployments.serverId, serverId) : undefined,
						ne(deployments.id, deploymentId),
					),
				);
			yield* placeWaiting(serverId);
		}
	}
});
