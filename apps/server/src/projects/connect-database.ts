import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import { databases } from "./databases";
import { editVariables } from "./edit-variables";
import { findService } from "./find-owned";
import { parseVariables } from "./parse-variables";
import { findProjectServices } from "./prepare-service";
import { toReference } from "./resolve-variables";
import { saveVariables } from "./save-variables";

export const connectDatabase = Effect.fn("connectDatabase")(function* (
	serviceId: string,
	databaseId: string,
) {
	const service = yield* findService(serviceId);
	const project = yield* findProjectServices(service.projectId);
	const database = project.find(({ id }) => id === databaseId);
	if (database === undefined) {
		return yield* new NotFound({ entity: "service", id: databaseId });
	}
	if (service.source._tag === "Database") {
		return yield* new Unavailable({
			message: `${service.name} is a database. Connect an app to it instead`,
		});
	}
	if (database.source._tag !== "Database") {
		return yield* new Unavailable({
			message: `${database.name} isn’t a database. Use its values in the variables of ${service.name}`,
		});
	}

	const { urlVariable } = databases[database.source.engine];
	const reference = toReference(database.name, urlVariable);
	const current = parseVariables(service.variables);
	const isConnected = Object.values(current).some((value) =>
		value.replaceAll(/\s/g, "").includes(reference),
	);
	if (isConnected) return { hasChanged: false, redeployedIds: [] };
	if (Object.hasOwn(current, urlVariable)) {
		return yield* new Unavailable({
			message: `${service.name} already has ${urlVariable}. Set it to ${reference} in its variables, or use another name`,
		});
	}
	const variables = yield* editVariables(
		service.variables,
		{ [urlVariable]: reference },
		[],
	);
	return yield* saveVariables(service, variables);
});
