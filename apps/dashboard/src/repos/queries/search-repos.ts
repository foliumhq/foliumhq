import { Unauthorized } from "@foliumhq/api/auth";
import { Repo, ReposUnavailable } from "@foliumhq/api/repo";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SearchRepos extends Query.Service<SearchRepos>()(
	"repos/SearchRepos",
	{
		args: { search: Schema.String },
		success: Schema.Array(Repo),
		error: Schema.Union([
			ReposUnavailable,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		staleTime: "30 seconds",
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) =>
				folium.Repos(args).pipe(Effect.map(({ repos }) => repos));
		}),
	);
}
