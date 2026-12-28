import { GitHubRpc, ReposRpc, ReposUnavailable } from "@foliumhq/api/repo";
import { Unavailable } from "@foliumhq/api/unavailable";
import * as LiveHandlers from "@foliumhq/live/live-handlers";

export const ReposLive = ReposRpc.toLayer({
	Repos: () =>
		new ReposUnavailable({ message: "Deploying a repo isn’t ready yet" }),
});

export const GitHubLive = LiveHandlers.toLayer(GitHubRpc)({
	ConnectGitHub: () =>
		new Unavailable({ message: "Connecting GitHub isn’t ready yet" }),
});
