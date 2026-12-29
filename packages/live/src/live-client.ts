import { Context, Effect, Predicate, Schedule, Stream } from "effect";
import { type Rpc, RpcClient, type RpcGroup } from "effect/rpc";
import { IsLive } from "./live-rpc";

const reconnect = Schedule.spaced("1 second").pipe(
	Schedule.while(({ input }) => Predicate.isTagged(input, "RpcClientError")),
);

export const make = Effect.fnUntraced(function* <R extends Rpc.Any>(
	group: RpcGroup.RpcGroup<R>,
) {
	const client = yield* RpcClient.make(group);
	const entries = Object.entries<(...args: ReadonlyArray<unknown>) => unknown>(
		client as never,
	).map(([tag, call]) => {
		const rpc = group.requests.get(tag) as unknown as Rpc.AnyWithProps;
		const isLive = Context.get(rpc.annotations, IsLive);
		return [
			tag,
			(...args: ReadonlyArray<unknown>) => {
				const result = call(...args);
				return isLive && Stream.isStream(result)
					? result.pipe(Stream.retry(reconnect), Stream.changes)
					: result;
			},
		];
	});
	return Object.fromEntries(entries) as typeof client;
});
