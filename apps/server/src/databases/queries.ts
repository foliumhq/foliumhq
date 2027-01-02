import { QueryFailed, type QueryResult } from "@foliumhq/api/database";
import { Unavailable } from "@foliumhq/api/unavailable";
import {
	Context,
	Deferred,
	Effect,
	Layer,
	Stream,
	SubscriptionRef,
} from "effect";
import type { Query } from "../daemon/protocol";

type Results = ReadonlyArray<QueryResult>;

type Asked = {
	readonly query: Query;
	readonly answer: Deferred.Deferred<Results, QueryFailed | Unavailable>;
};

type Connection = {
	readonly id: symbol;
	readonly isOutdated: boolean;
	readonly asked: ReadonlyArray<Asked>;
};

const make = Effect.gen(function* () {
	const connections = yield* SubscriptionRef.make<
		ReadonlyMap<string, Connection>
	>(new Map());

	const setAsked = (
		serverId: string,
		change: (asked: ReadonlyArray<Asked>) => ReadonlyArray<Asked>,
	) =>
		SubscriptionRef.update(connections, (current) => {
			const connection = current.get(serverId);
			if (connection === undefined) return current;
			const asked = change(connection.asked);
			return new Map(current).set(serverId, { ...connection, asked });
		});

	const lose = ({ asked }: Connection) =>
		Effect.forEach(asked, ({ answer }) =>
			Deferred.fail(
				answer,
				new Unavailable({
					message:
						"The server disconnected before answering. Check if this ran before you run it again",
				}),
			),
		);

	const connect = Effect.fnUntraced(function* (
		serverId: string,
		connection: Connection,
	) {
		const earlier = (yield* SubscriptionRef.get(connections)).get(serverId);
		yield* SubscriptionRef.update(connections, (current) =>
			new Map(current).set(serverId, connection),
		);
		if (earlier !== undefined) yield* lose(earlier);
	});

	const disconnect = Effect.fnUntraced(function* (
		serverId: string,
		id: symbol,
	) {
		const current = (yield* SubscriptionRef.get(connections)).get(serverId);
		if (current?.id !== id) return;
		yield* SubscriptionRef.update(connections, (others) => {
			const next = new Map(others);
			next.delete(serverId);
			return next;
		});
		yield* lose(current);
	});

	const askedOn = (serverId: string, isOutdated: boolean) =>
		Stream.unwrap(
			Effect.gen(function* () {
				const id = Symbol(serverId);
				yield* Effect.acquireRelease(
					connect(serverId, { id, isOutdated, asked: [] }),
					() => disconnect(serverId, id),
				);
				return SubscriptionRef.changes(connections).pipe(
					Stream.map((current) => current.get(serverId)?.asked ?? []),
					Stream.changes,
					Stream.map((asked) => asked.map(({ query }) => query)),
				);
			}),
		);

	const settle = Effect.fnUntraced(function* (
		serverId: string,
		queryId: string,
		answer: Effect.Effect<Results, QueryFailed>,
	) {
		const current = yield* SubscriptionRef.get(connections);
		const asked = current
			.get(serverId)
			?.asked.find(({ query }) => query.id === queryId);
		if (asked !== undefined) yield* Deferred.complete(asked.answer, answer);
	});

	const ask = Effect.fn("Queries.ask")(function* (
		serverId: string,
		query: Query,
	) {
		const connection = (yield* SubscriptionRef.get(connections)).get(serverId);
		if (connection === undefined) {
			return yield* new Unavailable({
				message: "This database’s server is offline",
			});
		}
		if (connection.isOutdated) {
			return yield* new Unavailable({
				message:
					"This database’s server needs an update first. Run its install command again",
			});
		}
		const answer = yield* Deferred.make<Results, QueryFailed | Unavailable>();
		return yield* Effect.acquireUseRelease(
			setAsked(serverId, (asked) => [...asked, { query, answer }]),
			() => Deferred.await(answer),
			() =>
				setAsked(serverId, (asked) =>
					asked.filter((other) => other.query !== query),
				),
		).pipe(
			Effect.timeoutOrElse({
				duration: "40 seconds",
				orElse: () =>
					new Unavailable({
						message: "This database’s server took too long to answer",
					}),
			}),
		);
	});

	return {
		askedOn,
		ask,
		finish: (serverId: string, queryId: string, results: Results) =>
			settle(serverId, queryId, Effect.succeed(results)),
		fail: (serverId: string, queryId: string, message: string) =>
			settle(serverId, queryId, new QueryFailed({ message })),
	};
});

export class Queries extends Context.Service<
	Queries,
	Effect.Success<typeof make>
>()("server/databases/Queries") {
	static readonly layer = Layer.effect(Queries, make);
}
