import { Writer } from "@foliumhq/live/live";
import { aliasedTable, and, eq, gt, inArray, notExists } from "drizzle-orm";
import { Effect } from "effect";
import { deploymentLogs, deployments } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { beginPhase, pending, waiting } from "../deployments/phase";
import { buildImage } from "./build-image";

const newer = aliasedTable(deployments, "newer");

export const rebuildImage = Effect.fn("rebuildImage")(function* (
	deploymentId: string,
	serverId: string,
) {
	const db = yield* Writer;
	const replacements = db
		.select()
		.from(newer)
		.where(
			and(
				eq(newer.serviceId, deployments.serviceId),
				inArray(newer.status, ["running", "live"]),
				gt(newer.createdAt, deployments.createdAt),
			),
		);
	const [lost] = yield* db
		.select()
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.where(
			and(
				eq(deployments.id, deploymentId),
				eq(deployments.serverId, serverId),
				inArray(deployments.status, ["running", "live"]),
				notExists(replacements),
			),
		);
	if (lost === undefined) return;

	const { source, plan } = lost.services;
	if (source._tag !== "Repo" || plan === null) return;
	yield* db
		.update(deployments)
		.set({
			status: "running",
			image: null,
			serverId: null,
			build: yield* beginPhase("Folium"),
			deploy: waiting,
			start: pending,
		})
		.where(eq(deployments.id, deploymentId));
	yield* db.insert(deploymentLogs).values({
		deploymentId,
		phase: "build",
		text: "The image was lost, so Folium is building it again",
	});
	yield* buildImage.schedule({
		deploymentId,
		repo: source.repo,
		branch: source.branch,
		commit: lost.deployments.commit,
		plan,
	});
});
