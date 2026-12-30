import { Reader } from "@foliumhq/live/live";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Effect } from "effect";
import type { Job } from "../daemon/protocol";
import { deployments } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { services } from "../db/project-tables";
import { LEAVING } from "./finish-move";
import movePostgres from "./move-postgres.sh" with { type: "text" };
import { gatewayImage } from "./run-gateway";
import waitForClients from "./wait-for-clients.sh" with { type: "text" };

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const toGatewayTarget = (connectionUrl: string) => {
	const { hostname, port, pathname, username, password } = new URL(
		connectionUrl,
	);
	return [
		`host=${hostname}`,
		`port=${port}`,
		`dbname=${quote(pathname.slice(1))}`,
		`user=${quote(decodeURIComponent(username))}`,
		`password=${quote(decodeURIComponent(password))}`,
	].join(" ");
};

export const findMoveJobs = Effect.fn("findMoveJobs")(function* (
	serverId: string,
) {
	const db = yield* Reader;
	const moving = yield* db
		.select()
		.from(hostings)
		.innerJoin(services, eq(services.id, hostings.serviceId))
		.innerJoin(deployments, eq(deployments.id, hostings.gatewayDeploymentId))
		.where(
			and(
				eq(deployments.serverId, serverId),
				eq(deployments.status, "live"),
				inArray(hostings.status, ["copying", "cancelling", "leaving"]),
				isNull(services.purgeAt),
			),
		);
	return moving.flatMap(
		({
			hostings: hosting,
			services: service,
			deployments: { id },
		}): Array<Job> => {
			const { moveId, connectionUrl, status, gatewayPassword } = hosting;
			if (gatewayPassword === null) return [];
			if (status === "leaving") {
				return [
					{
						id: `${moveId}${LEAVING}`,
						deploymentId: id,
						isCancelled: false,
						neverFails: true,
						image: gatewayImage,
						command: ["sh", "-c", waitForClients],
						environment: { GATEWAY_PASSWORD: gatewayPassword },
					},
				];
			}
			const { POSTGRES_PASSWORD: password } = service.environment;
			if (connectionUrl === null || password === undefined) return [];
			return [
				{
					id: moveId,
					deploymentId: id,
					isCancelled: status === "cancelling",
					neverFails: false,
					image: "ghcr.io/planetscale/pgcopydb:0.21.0",
					command: ["bash", "-c", movePostgres],
					environment: {
						POSTGRES_PASSWORD: password,
						GATEWAY_PASSWORD: gatewayPassword,
						GATEWAY_TARGET: toGatewayTarget(connectionUrl),
						TARGET_URL: connectionUrl,
					},
				},
			];
		},
	);
});
