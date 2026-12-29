import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import { canMove, prepareService } from "./prepare-service";
import type { StoredService } from "./resolve-variables";

export const settle = Effect.fn("settle")(function* (
	project: ReadonlyArray<StoredService>,
) {
	const settled = [...project];
	for (const _ of project) {
		let hasMoved = false;
		for (const [index, service] of settled.entries()) {
			if (!canMove(service)) continue;
			const { homeId } = yield* prepareService(service, settled);
			if (homeId === null || service.serverIds.includes(homeId)) continue;
			settled[index] = { ...service, serverIds: [homeId] };
			hasMoved = true;
		}
		if (!hasMoved) break;
	}
	return settled;
});

export const checkChange = Effect.fn("checkChange")(function* (
	before: ReadonlyArray<StoredService>,
	changed: ReadonlyArray<StoredService>,
) {
	const findChanged = (id: string) =>
		changed.find((service) => service.id === id);
	const after = before.map((service) => findChanged(service.id) ?? service);
	const settled = yield* settle(after);
	const moved = settled.filter(({ id, serverIds: [serverId] }) =>
		before.some(
			({ id: earlierId, serverIds: [earlier] }) =>
				id === earlierId && earlier !== undefined && earlier !== serverId,
		),
	);
	for (const service of settled) {
		const { error } = yield* prepareService(service, settled);
		if (error === null) continue;
		if (findChanged(service.id) !== undefined) {
			return yield* new Unavailable({ message: error });
		}
		const earlier = before.find(({ id }) => id === service.id) ?? service;
		if ((yield* prepareService(earlier, before)).error !== null) continue;
		const names = moved.map(({ name }) => name).join(", ");
		return yield* new Unavailable({
			message:
				moved.length === 0
					? error
					: `This would move ${names} to another server. ${error}`,
		});
	}
	return after;
});
