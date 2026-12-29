import { Effect } from "effect";
import { resolveVariables, type StoredService } from "./resolve-variables";

const findReachable = Effect.fn("findReachable")(function* (
	service: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const reachable = new Set<StoredService>();
	const pending = [service];
	for (const next of pending) {
		const { used } = yield* resolveVariables(next, project).pipe(
			Effect.catchTag("Unavailable", () => Effect.succeed({ used: [] })),
		);
		const found = used.filter((other) => !reachable.has(other));
		for (const other of found) reachable.add(other);
		pending.push(...found);
	}
	return [...reachable];
});

export const findCircle = Effect.fn("findCircle")(function* (
	service: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const reachable = yield* findReachable(service, project);
	const circle = yield* Effect.filter(
		reachable.filter(({ id }) => id !== service.id),
		(other) =>
			Effect.map(findReachable(other, project), (back) =>
				back.some(({ id }) => id === service.id),
			),
	);
	const isClosed = reachable.every(
		({ id }) => id === service.id || circle.some((other) => other.id === id),
	);
	return { circle, isClosed };
});
