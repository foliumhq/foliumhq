import type { Deployment } from "@foliumhq/api/deployment";
import type { Service } from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import { isPinned } from "@foliumhq/api/service-status";

export type ServerWait = "needed" | Server | null;

export function getServerWait(
	service: Service,
	deployment: Deployment | null,
	servers: ReadonlyArray<Server> | null,
): ServerWait {
	if (servers === null || deployment === null || isPinned(service)) return null;
	const { status, deploy } = deployment;
	const isWaiting =
		status === "running" &&
		deploy.status === "waiting" &&
		!servers.some(({ name }) => name === deploy.where);
	if (!isWaiting || servers.some(({ status }) => status === "online")) {
		return null;
	}
	const coming = servers.find(
		({ status }) => status === "creating" || status === "connecting",
	);
	return coming ?? "needed";
}
