import {
	Config,
	Context,
	DateTime,
	Effect,
	FileSystem,
	Layer,
	Option,
	Ref,
	Schema,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

const BYTES_IN_GB = 1_000_000_000;

const Totals = Schema.Struct({
	month: Schema.String,
	bytes: Schema.Record(Schema.String, Schema.Finite),
});
export type Totals = typeof Totals.Type;

const Counters = Schema.Struct({
	proxies: Schema.Array(
		Schema.Struct({
			name: Schema.String,
			todayTrafficIn: Schema.Finite,
			todayTrafficOut: Schema.Finite,
		}),
	),
});

export const addTraffic = (
	totals: Totals,
	month: string,
	seen: ReadonlyMap<string, number>,
	counted: ReadonlyMap<string, number>,
): Totals => {
	const bytes = { ...(totals.month === month && totals.bytes) };
	for (const [name, count] of counted) {
		const before = seen.get(name) ?? 0;
		const [serverId = name] = name.split(".");
		const added = count >= before ? count - before : count;
		bytes[serverId] = (bytes[serverId] ?? 0) + added;
	}
	return { month, bytes };
};

const make = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const http = yield* HttpClient.HttpClient;
	const monthlyGB = yield* Config.option(Config.Finite("MONTHLY_GB"));
	const TotalsFile = Schema.fromJsonString(Totals);
	const totals = yield* fs.readFileString("data/traffic.json").pipe(
		Effect.flatMap(Schema.decodeUnknownEffect(TotalsFile)),
		Effect.orElseSucceed((): Totals => ({ month: "", bytes: {} })),
		Effect.flatMap(Ref.make),
	);
	const seen = yield* Ref.make<ReadonlyMap<string, number>>(new Map());

	const count = Effect.gen(function* () {
		const answers = yield* Effect.forEach(["https", "tcp", "udp"], (type) =>
			http
				.get(`http://127.0.0.1:7500/api/proxy/${type}`)
				.pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(Counters))),
		);
		const counted = new Map(
			answers
				.flatMap(({ proxies }) => proxies)
				.map((proxy) => [
					proxy.name,
					proxy.todayTrafficIn + proxy.todayTrafficOut,
				]),
		);
		const month = DateTime.formatIsoDateUtc(yield* DateTime.now).slice(0, 7);
		const before = yield* Ref.getAndSet(seen, counted);
		const next = yield* Ref.updateAndGet(totals, (current) =>
			addTraffic(current, month, before, counted),
		);
		const text = yield* Schema.encodeEffect(TotalsFile)(next);
		yield* fs.writeFileString("data/traffic.next.json", text);
		yield* fs.rename("data/traffic.next.json", "data/traffic.json");
	});

	yield* fs.makeDirectory("data", { recursive: true });
	yield* count.pipe(
		Effect.tapCause((cause) => Effect.logWarning("Counting failed", cause)),
		Effect.ignoreCause,
		Effect.delay("15 seconds"),
		Effect.forever,
		Effect.forkScoped,
	);

	const hasTrafficLeft = (serverId: string) =>
		Effect.map(
			Ref.get(totals),
			({ bytes }) =>
				Option.isNone(monthlyGB) ||
				(bytes[serverId] ?? 0) < monthlyGB.value * BYTES_IN_GB,
		);
	return { hasTrafficLeft };
});

export class Traffic extends Context.Service<
	Traffic,
	Effect.Success<typeof make>
>()("relay/Traffic") {
	static readonly layer = Layer.effect(Traffic, make);
}
