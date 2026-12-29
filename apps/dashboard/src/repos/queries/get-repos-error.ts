import { AsyncResult } from "effect/reactivity";
import type { SearchRepos } from "./search-repos";

export function getReposError(
	repos: AsyncResult.AsyncResult<
		typeof SearchRepos.success.Type,
		typeof SearchRepos.error.Type
	>,
) {
	return AsyncResult.builder(repos)
		.onErrorTag("ReposUnavailable", ({ message }) => message)
		.orElse(() =>
			AsyncResult.isFailure(repos) ? "Couldn’t load your repos." : null,
		);
}
