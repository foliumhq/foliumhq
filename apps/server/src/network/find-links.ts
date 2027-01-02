import type { LinkProblem, ServerLink } from "@foliumhq/api/server";
import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { linkRequests, serverLinks, servers } from "../db/deploy-tables";
import { explainLink } from "./explain-link";
import { getCloud } from "./get-cloud";

type Server = typeof servers.$inferSelect;
type Pair = { readonly serverId: string; readonly peerId: string };

const getStatus = (reports: ReadonlyArray<boolean>): ServerLink["status"] => {
	if (reports.includes(false)) return "failed";
	return reports.includes(true) ? "connected" : "connecting";
};

const getProblem = (first: Server, second: Server): LinkProblem => {
	const { server, fix, message } = explainLink(first, second);
	return {
		message: `${first.name} and ${second.name} can’t connect. ${message}`,
		serverId: server.id,
		cloud: getCloud(server),
		fix,
	};
};

export const findLinks = Effect.fn("findLinks")(function* (
	organizationId: string,
) {
	const db = yield* Reader;
	const active = yield* db
		.select()
		.from(servers)
		.where(
			and(eq(servers.organizationId, organizationId), isNull(servers.purgeAt)),
		);
	const inOrganization = eq(servers.organizationId, organizationId);
	const reports = yield* db
		.select({
			serverId: serverLinks.serverId,
			peerId: serverLinks.peerId,
			isConnected: serverLinks.isConnected,
		})
		.from(serverLinks)
		.innerJoin(servers, eq(servers.id, serverLinks.serverId))
		.where(inOrganization);
	const requests = yield* db
		.select({ serverId: linkRequests.serverId, peerId: linkRequests.peerId })
		.from(linkRequests)
		.innerJoin(servers, eq(servers.id, linkRequests.serverId))
		.where(inOrganization);

	return active.flatMap((first, index) =>
		active.slice(index + 1).flatMap((second) => {
			const ids = [first.id, second.id];
			const isBetween = (row: Pair) =>
				ids.includes(row.serverId) && ids.includes(row.peerId);
			const own = reports.filter(isBetween);
			if (own.length === 0 && !requests.some(isBetween)) return [];
			const areOnline = first.status === "online" && second.status === "online";
			const status = areOnline
				? getStatus(own.map(({ isConnected }) => isConnected))
				: "connecting";
			const problem = status === "failed" ? getProblem(first, second) : null;
			return [{ serverIds: ids, status, problem }];
		}),
	);
});
