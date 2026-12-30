import { Reader } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { hostings } from "../db/hosting-tables";
import { databases } from "../projects/databases";
import type { StoredService } from "../projects/resolve-variables";

export const getHostedUrl = ({ source, environment }: StoredService) =>
	source._tag === "Database"
		? environment[databases[source.engine].urlVariable]
		: undefined;

export const isHosted = (service: StoredService) =>
	getHostedUrl(service) !== undefined;

export const isMoving = Effect.fn("isMoving")(function* (serviceId: string) {
	const db = yield* Reader;
	const found = yield* db
		.select()
		.from(hostings)
		.where(
			and(
				eq(hostings.serviceId, serviceId),
				inArray(hostings.status, [
					"copying",
					"cancelling",
					"switching",
					"leaving",
				]),
			),
		);
	return found.length > 0;
});
