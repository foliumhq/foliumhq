import type { ServiceSource } from "@foliumhq/api/project";
import { Writer } from "@foliumhq/live/live";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { pending, waiting } from "./phase";
import { placeDeployments } from "./place-deployments";

const getImage = (source: ServiceSource) => {
	switch (source._tag) {
		case "Image":
			return source.image;
		case "Database":
			return `${source.engine}:${source.version}-alpine`;
		default:
			return null;
	}
};

export const startDeployment = Effect.fn("startDeployment")(function* (
	serviceId: string,
) {
	const db = yield* Writer;
	yield* db
		.update(deployments)
		.set({ status: "cancelled" })
		.where(
			and(
				eq(deployments.serviceId, serviceId),
				eq(deployments.status, "running"),
			),
		);
	const found = yield* db
		.select({
			source: services.source,
			organizationId: projects.organizationId,
		})
		.from(services)
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(eq(services.id, serviceId));

	for (const { source, organizationId } of found) {
		yield* db.insert(deployments).values({
			serviceId,
			image: getImage(source),
			build: { ...pending, status: "done" },
			deploy: waiting,
			start: pending,
		});
		yield* placeDeployments(organizationId);
	}
});
