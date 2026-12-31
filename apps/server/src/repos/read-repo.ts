import * as Action from "@foliumhq/live/action";
import { Writer } from "@foliumhq/live/live";
import { and, eq, isNull, max } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { imports } from "../db/deploy-tables";
import { connections, services } from "../db/project-tables";
import { startDeployment } from "../deployments/start-deployment";
import { getFreeName } from "../projects/get-free-name";
import { App } from "./app";
import { chooseApps } from "./choose-apps";
import { findApps } from "./find-apps";
import { GitHub, RepoUnreadable } from "./github";

const PORT = 3000;

export const readRepo = Action.make("ReadRepo", {
	payload: {
		importId: Schema.String,
		projectId: Schema.String,
		repo: Schema.String,
		tree: Schema.optional(Schema.NullOr(Schema.String)),
		userId: Schema.optional(Schema.NullOr(Schema.String)),
	},
	success: Schema.Struct({
		repo: Schema.String,
		repoId: Schema.Int,
		branch: Schema.String,
		commit: Schema.Struct({
			sha: Schema.String,
			message: Schema.String,
			branch: Schema.String,
		}),
		apps: Schema.Array(App),
	}),
});

export const ReadRepoLive = readRepo.toLayer({
	run: Effect.fn("ReadRepo")(function* ({ repo, tree = null, userId = null }) {
		const gitHub = yield* GitHub;
		const found = yield* gitHub.readRepo(userId, repo, tree).pipe(
			Effect.timeoutOrElse({
				duration: "2 minutes",
				orElse: () =>
					new RepoUnreadable({ message: "GitHub took too long to answer" }),
			}),
		);
		const apps = findApps(found, yield* chooseApps(found));
		if (apps.length === 0) {
			return yield* new RepoUnreadable({
				message: `Couldn’t find an app to run in ${tree ?? found.repo}`,
			});
		}
		return { ...found, apps };
	}),
	onSuccess: Effect.fn("ReadRepo.onSuccess")(function* (
		{ importId, projectId, repo: askedRepo, userId },
		{ repo, repoId, branch, commit, apps },
	) {
		const db = yield* Writer;
		const existing = yield* db
			.select({ source: services.source })
			.from(services)
			.where(and(eq(services.projectId, projectId), isNull(services.purgeAt)));
		const isHere = existing.some(
			({ source }) => source._tag === "Repo" && source.repo === repo,
		);
		if (isHere && askedRepo.toLowerCase() !== repo.toLowerCase()) {
			yield* db
				.update(imports)
				.set({
					status: "failed",
					error: `${askedRepo} is now ${repo}, which is already here`,
				})
				.where(eq(imports.id, importId));
			return;
		}
		const removed = yield* db
			.delete(imports)
			.where(eq(imports.id, importId))
			.returning();
		if (removed.length === 0) return;

		const [last] = yield* db
			.select({ column: max(services.column) })
			.from(services)
			.where(eq(services.projectId, projectId));
		const firstColumn = (last?.column ?? -1) + 1;
		const added: Array<{ id: string; kind: App["kind"] }> = [];
		for (const [index, app] of apps.entries()) {
			const { name, kind, directory, summary, plan } = app;
			const rows = yield* db
				.insert(services)
				.values({
					projectId,
					importId,
					name: yield* getFreeName(projectId, name),
					kind,
					source: { _tag: "Repo", repo, branch, directory, summary },
					repoId,
					userId,
					plan,
					port: PORT,
					environment: { PORT: `${PORT}` },
					column: firstColumn + index,
					row: 0,
				})
				.returning({ id: services.id, kind: services.kind });
			added.push(...rows);
		}

		const [api, ...otherApis] = added.filter(({ kind }) => kind === "api");
		const sites = added.filter(({ kind }) => kind === "site");
		if (api !== undefined && otherApis.length === 0 && sites.length > 0) {
			yield* db
				.insert(connections)
				.values(sites.map(({ id }) => ({ from: id, to: api.id })));
		}
		for (const { id } of added) yield* startDeployment(id, commit);
	}),
	onFailure: Effect.fn("ReadRepo.onFailure")(function* (
		{ importId },
		{ message },
	) {
		const db = yield* Writer;
		yield* db
			.update(imports)
			.set({ status: "failed", error: message })
			.where(eq(imports.id, importId));
	}),
});
