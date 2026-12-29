import { Writer } from "@foliumhq/live/live";
import { and, arrayContains, eq, getTableColumns } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { restoreService } from "./restore-service";

export const restoreServer = Effect.fn("restoreServer")(function* (
	serverId: string,
) {
	const db = yield* Writer;
	const deletedTogether = yield* db
		.select(getTableColumns(services))
		.from(services)
		.innerJoin(servers, eq(servers.purgeAt, services.purgeAt))
		.where(
			and(
				eq(servers.id, serverId),
				arrayContains(services.serverIds, [serverId]),
			),
		);
	yield* db
		.update(servers)
		.set({ purgeAt: null })
		.where(eq(servers.id, serverId));
	for (const service of deletedTogether) yield* restoreService(service);
});
