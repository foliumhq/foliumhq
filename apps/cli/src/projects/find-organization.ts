import { Effect, Option } from "effect";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { openProject } from "./open-project";

export const findOrganization = Effect.fn("findOrganization")(function* (
	project: Option.Option<string>,
) {
	if (Option.isSome(project)) {
		const { organizationId } = yield* openProject(project);
		return organizationId;
	}
	const folium = yield* Folium;
	const { organizations } = yield* readNow(folium.Session({}));
	const [organization] = organizations;
	if (organization === undefined) {
		return yield* new CliFailure({
			code: "not_found",
			message: "Your account has no organization",
			next: [],
		});
	}
	return organization.id;
});
