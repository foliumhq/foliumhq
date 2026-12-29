import { Resolver } from "node:dns/promises";
import { Effect } from "effect";

const ask = (lookup: () => Promise<ReadonlyArray<string>>) =>
	Effect.tryPromise(lookup).pipe(
		Effect.timeout("5 seconds"),
		Effect.orElseSucceed((): ReadonlyArray<string> => []),
	);

export const findAddresses = Effect.fn("findAddresses")(function* (
	name: string,
) {
	const resolver = new Resolver();
	const labels = name.split(".");
	const zones = labels.slice(0, -1).map((_, index) => labels.slice(index));
	const nameServers = yield* Effect.reduce(
		zones,
		(): ReadonlyArray<string> => [],
		(found, zone) =>
			found.length > 0
				? Effect.succeed(found)
				: ask(() => resolver.resolveNs(zone.join("."))),
	);
	const hosts = yield* Effect.forEach(
		nameServers,
		(host) => ask(() => resolver.resolve4(host)),
		{ concurrency: "unbounded" },
	);
	if (hosts.flat().length === 0) return [];

	resolver.setServers(hosts.flat());
	const addresses = yield* Effect.all(
		[ask(() => resolver.resolve4(name)), ask(() => resolver.resolve6(name))],
		{ concurrency: "unbounded" },
	);
	return addresses.flat();
});
