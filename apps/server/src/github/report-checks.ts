import { Live, Reader, Writer } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	asc,
	eq,
	exists,
	gt,
	isNull,
	ne,
	or,
	sql,
} from "drizzle-orm";
import { Array, Effect, Option } from "effect";
import { ServerConfig } from "../config";
import { deployments } from "../db/deploy-tables";
import { gitHubChecks } from "../db/github-tables";
import { services } from "../db/project-tables";
import { repeatEvery } from "../repeat-every";
import { describeCheck, findPublicError } from "./describe-check";
import { GitHubClient, noneIfRefused } from "./github-client";

const namesake = aliasedTable(services, "namesake");

const findOutdated = Effect.fn("findOutdatedChecks")(function* () {
	const db = yield* Reader;
	const namesakes = db
		.select()
		.from(namesake)
		.where(
			and(
				eq(namesake.repoId, services.repoId),
				eq(namesake.name, services.name),
				ne(namesake.id, services.id),
				isNull(namesake.purgeAt),
			),
		);
	const rows = yield* db
		.select({
			deployment: deployments,
			service: services,
			check: gitHubChecks,
			hasNamesake: exists(namesakes).mapWith(Boolean),
		})
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.leftJoin(gitHubChecks, eq(gitHubChecks.deploymentId, deployments.id))
		.where(
			and(
				eq(services.deploysOnPush, true),
				or(
					gt(deployments.createdAt, sql`now() - interval '1 hour'`),
					eq(gitHubChecks.isFinished, false),
				),
			),
		)
		.orderBy(asc(deployments.createdAt));
	return rows.flatMap(({ deployment, service, check, hasNamesake }) => {
		const sha = check?.sha ?? deployment.commit?.sha;
		const { repoId } = service;
		const { title, conclusion } = describeCheck(deployment);
		if (sha === undefined || repoId === null) return [];
		if (check?.title === title) return [];
		const { id: serviceId, name, projectId, userId } = service;
		return {
			deploymentId: deployment.id,
			serviceId,
			projectId,
			userId,
			repoId,
			checkId: check?.checkId ?? null,
			name: hasNamesake
				? `Folium / ${name} (${projectId.slice(0, 8)})`
				: `Folium / ${name}`,
			sha,
			startedAt: deployment.createdAt,
			title,
			conclusion,
			error: findPublicError(deployment.error),
		};
	});
});

type Outdated = Effect.Success<ReturnType<typeof findOutdated>>[number];

const makeSummary = ({
	serviceId,
	projectId,
	deploymentId,
	conclusion,
	error,
}: Outdated) => {
	const command = `folium logs ${serviceId} --project ${projectId} --deployment ${deploymentId}`;
	const logs = `\`\`\`sh\n${command}\n\`\`\``;
	if (conclusion !== "failure") return logs;
	const reason = error === null ? "" : `${error}\n\n`;
	return `${reason}Folium keeps the full error and the logs out of GitHub. To read them:\n\n${logs}`;
};

const sendCheck = Effect.fn("sendCheck")(function* (outdated: Outdated) {
	const client = yield* GitHubClient;
	const { publicUrl } = yield* ServerConfig;
	const { repoId, checkId, userId, name, sha, title, conclusion } = outdated;
	const token = yield* client.getCheckToken(repoId);
	if (Option.isNone(token)) return checkId;
	const canPost =
		checkId !== null || (yield* client.canWrite(userId, repoId, token));
	if (!canPost) return null;
	return yield* client.saveCheck(
		repoId,
		checkId,
		{
			name,
			...(checkId === null && { head_sha: sha }),
			external_id: outdated.deploymentId,
			details_url: `${publicUrl.origin}/p/${outdated.projectId}`,
			started_at: outdated.startedAt.toISOString(),
			...(conclusion === null ? { status: "in_progress" } : { conclusion }),
			output: { title, summary: makeSummary(outdated) },
		},
		token,
	);
}, Effect.scoped);

const reportCheck = Effect.fn("reportCheck")(
	function* (outdated: Outdated) {
		const live = yield* Live;
		const sent = yield* sendCheck(outdated).pipe(noneIfRefused);
		const saved = {
			checkId: Option.getOrElse(sent, () => outdated.checkId),
			sha: outdated.sha,
			title: outdated.title,
			isFinished: outdated.conclusion !== null,
		};
		yield* live.mutation(
			Effect.flatMap(Writer, (db) =>
				db
					.insert(gitHubChecks)
					.values({ deploymentId: outdated.deploymentId, ...saved })
					.onConflictDoUpdate({
						target: gitHubChecks.deploymentId,
						set: saved,
					}),
			),
		);
	},
	(effect, { deploymentId }) =>
		Effect.catch(effect, (error) =>
			Effect.logWarning(`Couldn’t tell GitHub about ${deploymentId}`, error),
		),
);

export const reportChecks = Effect.fn("reportChecks")(function* () {
	const live = yield* Live;
	const outdated = yield* live.read(findOutdated());
	const byService = Array.groupBy(outdated, ({ serviceId }) => serviceId);
	yield* Effect.forEach(
		Object.values(byService),
		Effect.forEach((check) => reportCheck(check), { discard: true }),
		{ concurrency: 10, discard: true },
	);
});

export const GitHubChecks = repeatEvery(
	"5 seconds",
	"GitHubChecks",
	reportChecks(),
);
