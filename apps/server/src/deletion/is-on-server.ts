import { Reader } from "@foliumhq/live/live";
import { and, arrayContains, eq, inArray, or } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { services } from "../db/project-tables";

export const isOnServer = Effect.fnUntraced(function* (serverId: string) {
	const db = yield* Reader;
	const running = db
		.select({ serviceId: deployments.serviceId })
		.from(deployments)
		.where(
			and(
				eq(deployments.serverId, serverId),
				inArray(deployments.status, ["running", "live"]),
			),
		);
	return or(
		arrayContains(services.serverIds, [serverId]),
		inArray(services.id, running),
	);
});
