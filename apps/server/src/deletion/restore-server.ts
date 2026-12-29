import { Writer } from "@foliumhq/live/live";
import { and, arrayContains, eq, getTableColumns } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { getFreeServerName } from "../servers/get-free-server-name";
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
	const [server] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serverId));
	if (server === undefined) return;
	const { organizationId, name } = server;
	yield* db
		.update(servers)
		.set({
			name: yield* getFreeServerName(organizationId, name),
			purgeAt: null,
		})
		.where(eq(servers.id, serverId));
	for (const service of deletedTogether) yield* restoreService(service);
});
