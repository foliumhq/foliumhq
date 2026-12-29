import { Unauthorized } from "@foliumhq/api/auth";
import { LogLine } from "@foliumhq/api/deployment";
import { NotFound } from "@foliumhq/api/not-found";
import { Effect, Schema, Stream } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class WatchDeploymentLogs extends Query.StreamService<WatchDeploymentLogs>()(
	"deployments/WatchDeploymentLogs",
	{
		args: { deploymentId: Schema.String },
		success: Schema.Array(LogLine),
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) =>
				folium.DeploymentLogs(args).pipe(
					Stream.mapAccum(
						(): ReadonlyArray<LogLine> => [],
						(lines, line) => {
							const next = [...lines, line];
							return [next, [next]] as const;
						},
					),
				);
		}),
	);
}
