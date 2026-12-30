import { Effect, Option } from "effect";
import { Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { findOne } from "../find-one";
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
	const next = ["folium organizations list"];
	if (Option.isSome(wanted)) {
		return yield* findOne(
			organizations,
			wanted.value,
			new CliFailure({
				code: "not_found",
				message: `You’re not in an organization called ${wanted.value}`,
				next,
			}),
		);
	}
	const [only, ...others] = organizations;
	if (only === undefined || others.length > 0) {
		const choices = organizations.map(({ id, name }) => `${name} (${id})`);
		return yield* new CliFailure({
			code: "bad_usage",
			message: `Pick an organization with --organization: ${choices.join(", ")}`,
			next,
		});
	}
	return only;
});

export const findOrganizationId = Effect.fn("findOrganizationId")(function* (
	organization: Option.Option<string>,
	project: Option.Option<string>,
) {
	if (Option.isNone(project)) {
		const { id } = yield* findOrganization(organization);
		return id;
	}
	const { name, organizationId } = yield* openProject(project);
	if (Option.isNone(organization)) return organizationId;
	const chosen = yield* findOrganization(organization);
	if (chosen.id === organizationId) return organizationId;
	return yield* new CliFailure({
		code: "bad_usage",
		message: `${name} isn’t in ${chosen.name}. Use only --project or --organization`,
		next: ["folium projects list"],
	});
});
