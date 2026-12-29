import { parseRepo } from "@foliumhq/api/parse-repo";
import { Effect, Option } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { CliFailure } from "../cli-failure";

const readGitRemote = Effect.gen(function* () {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	return yield* spawner
		.string(
			ChildProcess.make("git", ["remote", "get-url", "origin"], {
				stderr: "ignore",
			}),
		)
		.pipe(Effect.orElseSucceed(() => ""));
});

export const findRepo = Effect.fn("findRepo")(function* (
	input: Option.Option<string>,
) {
	const address = Option.isSome(input) ? input.value : yield* readGitRemote;
	const found = parseRepo(address);
	if (found !== undefined) {
		const { repo, directory } = found;
		return { repo, directory, address: directory === null ? repo : address };
	}
	return yield* new CliFailure({
		code: "bad_usage",
		message: Option.isSome(input)
			? `${address} isn’t a GitHub repo. Write it as owner/name`
			: "This folder has no GitHub remote. Say which repo to deploy",
		next: ["folium deploy <owner/repo>"],
	});
});
