import { CurrentUser } from "@foliumhq/api/auth";
import { GitHubRpc, ReposRpc } from "@foliumhq/api/repo";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Live, Reader } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { accounts } from "../db/auth-tables";
import { GitHub } from "./github";

const findGitHubAccounts = Effect.fn("findGitHubAccounts")(function* () {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	return yield* db
		.select({ id: accounts.id })
		.from(accounts)
		.where(
			and(eq(accounts.userId, user.id), eq(accounts.providerId, "github")),
		);
});

export const ReposLive = ReposRpc.toLayer(
	Effect.gen(function* () {
		const live = yield* Live;
		const gitHub = yield* GitHub;

		return {
			Repos: Effect.fn("Repos")(function* ({ search }) {
				const connected = yield* live.read(findGitHubAccounts());
				const repos = yield* gitHub.listRepos(search);
				return {
					isGitHubConnected: connected.length > 0,
					repos: repos.map((repo) => ({
						fullName: repo.full_name,
						language: repo.language,
						pushedAt: repo.pushed_at,
						isPrivate: repo.private,
					})),
				};
			}),
		};
	}),
);

export const GitHubLive = LiveHandlers.toLayer(GitHubRpc)({
	ConnectGitHub: () =>
		new Unavailable({ message: "Connecting GitHub isn’t ready yet" }),
});
