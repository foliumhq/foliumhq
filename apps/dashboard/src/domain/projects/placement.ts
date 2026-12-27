import type { Project, Server, Service } from "./project";

export type Placement = {
	key: string;
	service: Service;
	server: Server;
	serverIndex: number;
	slot: number;
	isReplica: boolean;
};

export function getPlacements(project: Project): ReadonlyArray<Placement> {
	return project.servers
		.flatMap((server, serverIndex) =>
			project.services
				.filter((service) => service.serverIds.includes(server.id))
				.map((service, slot) => ({
					key: `${service.id}@${server.id}`,
					service,
					server,
					serverIndex,
					slot,
					isReplica: service.serverIds[0] !== server.id,
				})),
		)
		.toSorted(
			(a, b) =>
				Number(a.isReplica) - Number(b.isReplica) ||
				a.service.position.column - b.service.position.column ||
				a.service.position.row - b.service.position.row,
		);
}
