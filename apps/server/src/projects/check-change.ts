import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import { tryPrepareService } from "./prepare-service";
import type { StoredService } from "./resolve-variables";

export const checkChange = Effect.fn("checkChange")(function* (
	before: ReadonlyArray<StoredService>,
	changed: ReadonlyArray<StoredService>,
) {
	const findChanged = (id: string) =>
		changed.find((service) => service.id === id);
	const after = before.map((service) => findChanged(service.id) ?? service);
	for (const service of after) {
		const { error } = yield* tryPrepareService(service, after);
		if (error === null) continue;
		const earlier = yield* tryPrepareService(service, before);
		if (findChanged(service.id) !== undefined || earlier.error === null) {
			return yield* new Unavailable({ message: error });
		}
	}
	return after;
});
