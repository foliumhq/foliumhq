import { Writer } from "@foliumhq/live/live";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { gitHubDeliveries } from "../db/github-tables";
import { services } from "../db/project-tables";
import { startDeployment } from "../deployments/start-deployment";

const Files = Schema.Array(Schema.String);

export const Push = Schema.Struct({
	ref: Schema.String,
	after: Schema.String,
	head_commit: Schema.NullOr(Schema.Struct({ message: Schema.String })),
	created: Schema.Boolean,
	deleted: Schema.Boolean,
	forced: Schema.Boolean,
	repository: Schema.Struct({ id: Schema.Int }),
	commits: Schema.Array(
		Schema.Struct({ added: Files, modified: Files, removed: Files }),
	),
});

const MAX_COMMITS = 2_048;

const getChangedFiles = ({
	created,
	forced,
	commits,
}: typeof Push.Type): ReadonlyArray<string> | "unknown" =>
	created || forced || commits.length === 0 || commits.length === MAX_COMMITS
		? "unknown"
		: commits.flatMap(({ added, modified, removed }) => [
				...added,
				...modified,
				...removed,
			]);

const isInside = (file: string, folder: string) =>
	file.startsWith(`${folder}/`);

export const deployPush = Effect.fn("deployPush")(function* (
	deliveryId: string,
	push: typeof Push.Type,
) {
	const db = yield* Writer;
	yield* db
		.delete(gitHubDeliveries)
		.where(lt(gitHubDeliveries.createdAt, sql`now() - interval '30 days'`));
	const isNew = yield* db
		.insert(gitHubDeliveries)
		.values({ id: deliveryId })
		.onConflictDoNothing()
		.returning();
	if (isNew.length === 0 || push.deleted) return;

	const found = yield* db
		.select()
		.from(services)
		.where(
			and(eq(services.repoId, push.repository.id), isNull(services.purgeAt)),
		);
	const apps = found.flatMap(({ id, projectId, source }) =>
		source._tag === "Repo" && push.ref === `refs/heads/${source.branch}`
			? { id, projectId, folder: source.directory }
			: [],
	);
	const files = getChangedFiles(push);
	const [message = ""] = push.head_commit?.message.split("\n") ?? [];
	const branch = push.ref.replace("refs/heads/", "");
	const commit = { sha: push.after, message, branch };

	for (const { id, projectId, folder } of apps) {
		const otherFolders = apps
			.filter((app) => app.projectId === projectId && app.folder !== folder)
			.map((app) => app.folder)
			.filter((other) => other !== "" && !isInside(folder, other));
		const isAffected =
			files === "unknown" ||
			folder === "" ||
			files.some(
				(file) =>
					isInside(file, folder) ||
					!otherFolders.some((other) => isInside(file, other)),
			);
		if (isAffected) yield* startDeployment(id, commit, { isPush: true });
	}
});
