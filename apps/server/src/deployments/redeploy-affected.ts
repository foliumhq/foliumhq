import { Effect } from "effect";
import { tryPrepareService } from "../projects/prepare-service";
import type { StoredService } from "../projects/resolve-variables";
import { redeployCurrent } from "./redeploy-current";

export const redeployAffected = Effect.fn("redeployAffected")(function* (
	before: ReadonlyArray<StoredService>,
	after: ReadonlyArray<StoredService>,
	changedId: string,
) {
	const affected: Array<string> = [];
	for (const service of after) {
		if (service.id === changedId) continue;
		const earlier = yield* tryPrepareService(service, before);
		const { variables, used } = yield* tryPrepareService(service, after);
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
		yield* redeployCurrent(service.id);
		affected.push(service.id);
	}
	return affected;
});
