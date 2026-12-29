import {
	Context,
	DateTime,
	Effect,
	Layer,
	Option,
	Predicate,
	Stream,
	SubscriptionRef,
} from "effect";

const MAX_LINES = 500;
const DAEMON_TAIL_LINES = 200;

type AppLine = {
	readonly number: number;
	readonly at: string;
	readonly text: string;
};

type Channel = {
	readonly serverId: string;
	readonly viewers: number;
	readonly lines: ReadonlyArray<AppLine> | null;
	readonly hasWholeLog: boolean;
};

const skipShown = (
	lines: ReadonlyArray<AppLine>,
	shown: ReadonlyArray<string>,
) => {
	const start = lines.findIndex((_, index) =>
		shown.every((text, offset) => lines[index + offset]?.text === text),
	);
	return start === -1 ? lines : lines.slice(start + shown.length);
};

const make = Effect.gen(function* () {
	const channels = yield* SubscriptionRef.make<ReadonlyMap<string, Channel>>(
		new Map(),
	);

	const update = (id: string, change: (channel?: Channel) => Channel | null) =>
		SubscriptionRef.update(channels, (current) => {
			const next = new Map(current);
			const channel = change(current.get(id));
			if (channel === null) next.delete(id);
			else next.set(id, channel);
			return next;
		});

	const watchedOn = (serverId: string) =>
		SubscriptionRef.changes(channels).pipe(
			Stream.map((current) =>
				[...current]
					.filter(([, channel]) => channel.serverId === serverId)
					.map(([id]) => id),
			),
			Stream.changesWith((a, b) => a.join() === b.join()),
		);

	const add = (
		serverId: string,
		id: string,
		added: ReadonlyArray<{ readonly at: string; readonly text: string }>,
	) =>
		SubscriptionRef.update(channels, (current) => {
			const channel = current.get(id);
			if (channel?.serverId !== serverId) return current;
			const lines = channel.lines ?? [];
			const hadWholeLog =
				channel.lines === null
					? added.length < DAEMON_TAIL_LINES
					: channel.hasWholeLog;
			const last = lines.at(-1);
			const fresh = added
				.filter(({ at }) => last === undefined || at > last.at)
				.map((line, index) => ({
					...line,
					number: (last?.number ?? 0) + index + 1,
				}));
			const next = [...lines, ...fresh];
			return new Map(current).set(id, {
				...channel,
				lines: next.slice(-MAX_LINES),
				hasWholeLog: hadWholeLog && next.length <= MAX_LINES,
			});
		});

	const watch = (serverId: string, id: string, shown: ReadonlyArray<string>) =>
		Stream.unwrap(
			Effect.gen(function* () {
				yield* Effect.acquireRelease(
					update(id, (channel) => ({
						serverId,
						lines: channel?.lines ?? null,
						hasWholeLog: channel?.hasWholeLog ?? false,
						viewers: (channel?.viewers ?? 0) + 1,
					})),
					() =>
						update(id, (channel) =>
							channel === undefined || channel.viewers === 1
								? null
								: { ...channel, viewers: channel.viewers - 1 },
						),
				);
				return SubscriptionRef.changes(channels).pipe(
					Stream.map((current) => current.get(id)),
					Stream.filter(Predicate.isNotUndefined),
					Stream.changesWith((a, b) => a.lines === b.lines),
					Stream.buffer({ capacity: 1, strategy: "sliding" }),
					Stream.mapAccum(
						(): number | null => null,
						(seen, { lines, hasWholeLog }) => {
							if (lines === null) return [seen, []] as const;
							const recent = lines.filter(({ number }) => number > (seen ?? 0));
							const isFirst = seen === null && hasWholeLog;
							const fresh = isFirst ? skipShown(recent, shown) : recent;
							return [lines.at(-1)?.number ?? 0, [fresh]] as const;
						},
					),
				);
			}),
		);

	return { watchedOn, add, watch };
});

export class AppLogs extends Context.Service<
	AppLogs,
	Effect.Success<typeof make>
>()("server/deployments/AppLogs") {
	static readonly layer = Layer.effect(AppLogs, make);
}

export const parseTime = (at: string) =>
	Option.getOrElse(DateTime.make(at), () => DateTime.makeUnsafe(0));
