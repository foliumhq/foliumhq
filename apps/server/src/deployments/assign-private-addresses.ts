import { Writer } from "@foliumhq/live/live";
import { asc, eq, max } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { privateProxies } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";

const LAST_NETWORK = 1_023;
const FIRST_HOST = 2;
const LAST_HOST = 4_094;

const getNextHost = (last: number, taken: ReadonlyArray<number | null>) => {
	const count = LAST_HOST - FIRST_HOST + 1;
	const hosts = Array.from(
		{ length: count },
		(_, index) => FIRST_HOST + ((last + 1 - FIRST_HOST + index) % count),
	);
	return hosts.find((host) => !taken.includes(host));
};

const assignNetwork = Effect.fn("assignNetwork")(function* (projectId: string) {
	const db = yield* Writer;
	const [project] = yield* db
		.select()
		.from(projects)
		.where(eq(projects.id, projectId));
	if (project === undefined || project.privateNetwork !== null) return;

	const [highest] = yield* db
		.select({ network: max(projects.privateNetwork) })
		.from(projects)
		.where(eq(projects.organizationId, project.organizationId));
	const privateNetwork = (highest?.network ?? 0) + 1;
	if (privateNetwork > LAST_NETWORK) return;
	yield* db
		.update(projects)
		.set({ privateNetwork })
		.where(eq(projects.id, projectId));
});

export const assignPrivateAddresses = Effect.fn("assignPrivateAddresses")(
	function* (projectId: string) {
		const db = yield* Writer;
		yield* assignNetwork(projectId);

		const rows = yield* db
			.select({
				id: deployments.id,
				status: deployments.status,
				serverId: deployments.serverId,
				host: deployments.privateHost,
			})
			.from(deployments)
			.innerJoin(services, eq(services.id, deployments.serviceId))
			.where(eq(services.projectId, projectId))
			.orderBy(asc(deployments.createdAt));
		const active = rows.filter(
			({ status }) => status === "running" || status === "live",
		);
		const proxies = yield* db
			.select()
			.from(privateProxies)
			.where(eq(privateProxies.projectId, projectId));
		const taken = [...active, ...proxies].map(({ host }) => host);
		const lastUsed = rows.findLast(({ host }) => host !== null);
		let last = lastUsed?.host ?? FIRST_HOST - 1;
		for (const { id, host } of active) {
			const next = getNextHost(last, taken);
			if (host !== null || next === undefined) continue;
			yield* db
				.update(deployments)
				.set({ privateHost: next })
				.where(eq(deployments.id, id));
			taken.push(next);
			last = next;
		}

		const serverIds = new Set(active.flatMap(({ serverId }) => serverId ?? []));
		for (const serverId of serverIds) {
			const host = getNextHost(last, taken);
			const isAssigned = proxies.some((proxy) => proxy.serverId === serverId);
			if (isAssigned || host === undefined) continue;
			yield* db.insert(privateProxies).values({ projectId, serverId, host });
			taken.push(host);
			last = host;
		}
	},
);
