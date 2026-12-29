import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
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

export const redeployAffected = Effect.fn("redeployAffected")(function* (
	before: ReadonlyArray<StoredService>,
	after: ReadonlyArray<StoredService>,
	changedId: string,
) {
	const affected: Array<string> = [];
	for (const service of after) {
		if (service.id === changedId) continue;
		const earlier = yield* prepareService(service, before);
		const { variables, used } = yield* prepareService(service, after);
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
		yield* redeployCurrent(service.id);
		affected.push(service.id);
	}
	return affected;
});
