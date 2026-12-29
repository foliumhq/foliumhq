import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { services } from "../db/project-tables";
import { redeployAffected } from "../deployments/redeploy-affected";
import { redeployCurrent } from "../deployments/redeploy-current";
import { checkChange } from "./check-change";
import { findBadLine } from "./parse-variables";
import { findProjectServices } from "./prepare-service";
import type { StoredService } from "./resolve-variables";

const MAX_LENGTH = 100_000;

export const saveVariables = Effect.fn("saveVariables")(function* (
	service: StoredService,
	variables: string,
) {
	const db = yield* Writer;
	if (variables === service.variables) {
		return { hasChanged: false, redeployedIds: [] };
	}
	if (variables.length > MAX_LENGTH) {
		return yield* new Unavailable({
			message: "That’s too much text. Variables can hold up to 100 KB",
		});
	}
	const badLine = findBadLine(variables);
	if (badLine !== undefined) {
		return yield* new Unavailable({
			message: `“${badLine}” has no value. Write it like NAME=value`,
		});
	}
	const before = yield* findProjectServices(service.projectId);
	const after = yield* checkChange(before, [{ ...service, variables }]);
	yield* db
		.update(services)
		.set({ variables })
		.where(eq(services.id, service.id));
	yield* redeployCurrent(service.id);
	const affected = yield* redeployAffected(before, after, service.id);
	return { hasChanged: true, redeployedIds: [service.id, ...affected] };
});
