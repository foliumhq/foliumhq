import { ReposRpc } from "@foliumhq/api/repo";
import { Effect } from "effect";
import { GitHub } from "./github";

export const ReposLive = ReposRpc.toLayer(
	Effect.gen(function* () {
		const gitHub = yield* GitHub;

		return {
			Repos: Effect.fn("Repos")(function* ({ search }) {
				const repos = yield* gitHub.listRepos(search);
				return repos.map((repo) => ({
					fullName: repo.full_name,
					language: repo.language,
					pushedAt: repo.pushed_at,
					isPrivate: repo.private,
				}));
			}),
		};
	}),
);
