import { Unauthorized } from "@foliumhq/api/auth";
import { LogLine } from "@foliumhq/api/deployment";
import { NotFound } from "@foliumhq/api/not-found";
import { Effect, Predicate, Schedule, Schema, Stream } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

const MAX_LINES = 1_000;

const keepRecent = (lines: ReadonlyArray<LogLine>) => {
	const firstStart = lines.findIndex(({ phase }) => phase === "start");
	if (firstStart === -1) return lines;
	return [
		...lines.slice(0, firstStart),
		...lines.slice(firstStart).slice(-MAX_LINES),
	];
};

const reconnect = Schedule.spaced("1 second").pipe(
	Schedule.while(({ input }) => Predicate.isTagged(input, "RpcClientError")),
);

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
				folium
					.DeploymentLogs({ ...args, isFollowing: true, isRecentOnly: true })
					.pipe(
						Stream.groupedWithin(MAX_LINES, "100 millis"),
						Stream.mapAccum(
							(): ReadonlyArray<LogLine> => [],
							(lines, added) => {
								const next = keepRecent([...lines, ...added]);
								return [next, [next]] as const;
							},
						),
						Stream.retry(reconnect),
						Stream.orElseIfEmpty(() => Stream.make([])),
					);
		}),
	);
}
