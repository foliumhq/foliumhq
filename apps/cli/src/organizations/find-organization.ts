import { Effect, Option } from "effect";
import { Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { openProject } from "../projects/open-project";

export const organizationFlag = Flag.String("organization").pipe(
	Flag.withAlias("o"),
	Flag.withDescription(
		"Organization name or id. Only needed if you have several",
	),
	Flag.optional,
);

export const findOrganization = Effect.fn("findOrganization")(function* (
	wanted: Option.Option<string>,
) {
	const folium = yield* Folium;
	const { organizations } = yield* readNow(folium.Session({}));
	const matches = Option.match(wanted, {
		onNone: () => organizations,
		onSome: (organization) =>
			organizations.filter(
				({ id, name }) => id === organization || name === organization,
			),
	});
	const [match, ...others] = matches;
	if (match === undefined || others.length > 0) {
		const choices = organizations.map(({ id, name }) => `${name} (${id})`);
		return yield* new CliFailure({
			code: match === undefined ? "not_found" : "bad_usage",
			message: `Pick an organization with --organization: ${choices.join(", ")}`,
			next: ["folium organizations list"],
		});
	}
	return match;
});

export const findOrganizationId = Effect.fn("findOrganizationId")(function* (
	organization: Option.Option<string>,
	project: Option.Option<string>,
) {
	if (Option.isNone(organization) && Option.isSome(project)) {
		const { organizationId } = yield* openProject(project);
		return organizationId;
	}
	const { id } = yield* findOrganization(organization);
	return id;
});
