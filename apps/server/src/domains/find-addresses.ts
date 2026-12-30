import { NODATA, NOTFOUND, Resolver } from "node:dns/promises";
import { Data, Effect, Predicate } from "effect";

class LookupFailed extends Data.TaggedError("LookupFailed")<{
	readonly cause: unknown;
}> {}

type Lookup = () => Promise<ReadonlyArray<string>>;

const isEmptyAnswer = ({ cause }: LookupFailed) =>
	Predicate.hasProperty(cause, "code") &&
	(cause.code === NODATA || cause.code === NOTFOUND);

const ask = (lookup: Lookup) =>
	Effect.tryPromise({
		try: lookup,
		catch: (cause) => new LookupFailed({ cause }),
	}).pipe(
		Effect.catchIf(isEmptyAnswer, () =>
			Effect.succeed<ReadonlyArray<string>>([]),
		),
		Effect.timeout("5 seconds"),
	);

const askAll = Effect.fn("askAll")(function* (lookups: ReadonlyArray<Lookup>) {
	const [answers, [failure]] = yield* Effect.partition(lookups, ask, {
		concurrency: "unbounded",
	});
	const found = answers.filter((answer) => answer.length > 0);
	if (found.length === 0 && failure !== undefined) return yield* failure;
	return found;
});

const openResolver = Effect.fn("openResolver")(function* (name: string) {
	const resolver = new Resolver();
	const labels = name.split(".");
	const zones = labels.slice(0, -1).map((_, index) => labels.slice(index));
	const [nameServers = []] = yield* askAll(
		zones.map((zone) => () => resolver.resolveNs(zone.join("."))),
	);
	const hosts = yield* askAll(
		nameServers.map((host) => () => resolver.resolve4(host)),
	);
	if (hosts.length === 0) return undefined;
	resolver.setServers(hosts.flat());
	return resolver;
});

export const findAddresses = Effect.fn("findAddresses")(function* (
	name: string,
) {
	const resolver = yield* openResolver(name);
	if (resolver === undefined) return [];
	const addresses = yield* askAll([
		() => resolver.resolve4(name),
		() => resolver.resolve6(name),
	]);
	return addresses.flat();
});

export const findTexts = Effect.fn("findTexts")(function* (name: string) {
	const resolver = yield* openResolver(name);
	if (resolver === undefined) return [];
	const texts = yield* askAll([
		() =>
			resolver
				.resolveTxt(name)
				.then((records) => records.map((parts) => parts.join(""))),
	]);
	return texts.flat();
});
