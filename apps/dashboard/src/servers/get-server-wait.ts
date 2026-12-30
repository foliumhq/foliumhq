import { Server } from "@foliumhq/api/server";
import { Schema } from "effect";

export const ServerWait = Schema.NullOr(
	Schema.Union([Schema.Literals(["needed"]), Server]),
);
export type ServerWait = typeof ServerWait.Type;

export function getServerWait(servers: ReadonlyArray<Server>): ServerWait {
	if (servers.some(({ status }) => status === "online")) return null;
	const coming = servers.find(
		({ status }) => status === "creating" || status === "connecting",
	);
	return coming ?? "needed";
}
