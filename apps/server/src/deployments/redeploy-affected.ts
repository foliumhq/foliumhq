import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { settle } from "../projects/check-change";
import { prepareService } from "../projects/prepare-service";
import type { StoredService } from "../projects/resolve-variables";
import { redeployCurrent } from "./redeploy-current";

const isUnplaced = Effect.fn("isUnplaced")(function* (serviceId: string) {
	const db = yield* Reader;
	const unplaced = yield* db
		.select({ id: deployments.id })
		.from(deployments)
		.where(
			and(
				eq(deployments.serviceId, serviceId),
				eq(deployments.status, "running"),
				isNull(deployments.serverId),
			),
		);
	return unplaced.length > 0;
});

const isWaitingToMove = Effect.fn("isWaitingToMove")(function* (
	{ id }: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const settled = yield* settle(project);
	const service = settled.find((other) => other.id === id);
	if (service === undefined) return false;
	const { error } = yield* prepareService(service, settled);
	return error === null;
});

export const redeployAffected = Effect.fn("redeployAffected")(function* (
	before: ReadonlyArray<StoredService>,
	after: ReadonlyArray<StoredService>,
	changedId: string,
) {
	const affected: Array<string> = [];
	for (const service of after) {
		if (service.id === changedId) continue;
		const earlier = yield* prepareService(service, before);
		const { variables, used, error } = yield* prepareService(service, after);
		const [serverId] = service.serverIds;
		const isStranded = used.some(
			({ id, serverIds: [usedServerId] }) =>
				id === changedId &&
				serverId !== undefined &&
				usedServerId !== undefined &&
				serverId !== usedServerId,
		);
		const hasNewValues =
			JSON.stringify(variables) !== JSON.stringify(earlier.variables);
		if (!hasNewValues && !isStranded) continue;
		if (!hasNewValues && (yield* isUnplaced(service.id))) continue;
		if (error !== null && (yield* isWaitingToMove(service, after))) continue;
		yield* redeployCurrent(service.id);
		affected.push(service.id);
	}
	return affected;
});
