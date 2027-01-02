import { CurrentUser } from "@foliumhq/api/auth";
import type { Deployment } from "@foliumhq/api/deployment";
import type { ServiceSource } from "@foliumhq/api/project";
import { Writer } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect, Equal, Option } from "effect";
import { buildImage } from "../builds/build-image";
import { deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import {
	findProjectServices,
	prepareService,
} from "../projects/prepare-service";
import { beginPhase, pending, waiting } from "./phase";
import { placeDeployments } from "./place-deployments";

const getImage = (source: Exclude<ServiceSource, { _tag: "Repo" }>) =>
	source._tag === "Image"
		? source.image
		: `${source.engine}:${source.version}-alpine`;

type Options = {
	readonly live?: typeof deployments.$inferSelect | undefined;
	readonly isPush?: boolean;
};

export const startDeployment = Effect.fn("startDeployment")(function* (
	serviceId: string,
	commit: Deployment["commit"] = null,
	{ live, isPush = false }: Options = {},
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
	const user = yield* Effect.serviceOption(CurrentUser);
	const found = yield* db
		.select()
		.from(services)
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(and(eq(services.id, serviceId), isNull(services.purgeAt)));

	for (const { services: service, projects: project } of found) {
		const { source, plan, startCommand, userId: deployerId } = service;
		const volume = { path: service.volumePath, isFile: service.isVolumeFile };
		const isKnownCode = commit !== null && deployerId !== null;
		const { variables, error } = yield* prepareService(
			service,
			yield* findProjectServices(service.projectId),
		);
		if (error !== null) {
			yield* db.insert(deployments).values({
				serviceId,
				commit,
				status: "failed",
				error,
				build: { ...pending, status: "failed" },
				deploy: pending,
				start: pending,
			});
			continue;
		}
		if (source._tag !== "Repo") {
			yield* db.insert(deployments).values({
				serviceId,
				startCommand,
				volume,
				image: getImage(source),
				variables,
				build: { ...pending, status: "done" },
				deploy: waiting,
				start: pending,
			});
			yield* placeDeployments(project.organizationId);
			continue;
		}

		const isBuilt =
			live !== undefined &&
			live.startCommand === startCommand &&
			Equal.equals(live.variables, variables);
		if (isBuilt) {
			yield* db.insert(deployments).values({
				serviceId,
				startCommand,
				volume,
				commit,
				image: live.image,
				port: live.port,
				variables,
				build: { ...pending, status: "done" },
				deploy: waiting,
				start: pending,
			});
			yield* placeDeployments(project.organizationId);
			continue;
		}

		if (plan === null) continue;
		const started = yield* db
			.insert(deployments)
			.values({
				serviceId,
				startCommand,
				volume,
				commit,
				variables,
				build: yield* beginPhase("Folium"),
				deploy: waiting,
				start: pending,
			})
			.returning({ deploymentId: deployments.id });
		const { repo, branch } = source;
		for (const { deploymentId } of started) {
			yield* buildImage.schedule({
				deploymentId,
				organizationId: project.organizationId,
				repo,
				branch,
				commit: isPush ? null : commit,
				plan,
				repoId: service.repoId,
				userId: Option.isNone(user) || isKnownCode ? deployerId : user.value.id,
				startCommand,
			});
		}
	}
});
