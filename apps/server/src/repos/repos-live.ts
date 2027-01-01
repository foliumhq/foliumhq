import { CurrentUser } from "@foliumhq/api/auth";
import { ReposRpc } from "@foliumhq/api/repo";
import { Effect, Option } from "effect";
import { ServerConfig } from "../config";
import { GitHubApp } from "../github/github-app";
import { GitHub } from "./github";

export const ReposLive = ReposRpc.toLayer(
	Effect.gen(function* () {
		const gitHub = yield* GitHub;
		const gitHubApp = yield* GitHubApp;
		const { publicUrl } = yield* ServerConfig;

		return {
			Repos: Effect.fn("Repos")(function* ({ search, limit = 8 }) {
				const { id: userId } = yield* CurrentUser;
				const repos = yield* gitHub.listRepos(userId, search, limit);
				const hasApp = Option.isSome(yield* gitHubApp.keys);
				const canCreate = yield* gitHubApp.canCreate(userId);
				return {
					repos: repos.map((repo) => ({
						fullName: repo.full_name,
						language: repo.language,
						pushedAt: repo.pushed_at,
						isPrivate: repo.private,
						isOwn: repo.isOwn,
					})),
					connectUrl:
						hasApp || canCreate
							? `${publicUrl.origin}/api/github/connect`
							: null,
				};
			}),
		};
	}),
);
