import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import { tryPrepareService } from "./prepare-service";
import type { StoredService } from "./resolve-variables";

export const checkChange = Effect.fn("checkChange")(function* (
	before: ReadonlyArray<StoredService>,
	changed: StoredService,
) {
	const after = before.map((service) =>
		service.id === changed.id ? changed : service,
	);
	for (const service of after) {
		const { error } = yield* tryPrepareService(service, after);
		if (error === null) continue;
		const earlier = yield* tryPrepareService(service, before);
		if (service.id === changed.id || earlier.error === null) {
			return yield* new Unavailable({ message: error });
		}
	}
	return after;
});
