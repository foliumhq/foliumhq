import { Effect, Option } from "effect";
import { Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";

export const projectFlag = Flag.String("project").pipe(
	Flag.withAlias("p"),
	Flag.withDescription("Project name or id. Only needed if you have several"),
	Flag.optional,
);

export const openProject = Effect.fn("openProject")(function* (
	wanted: Option.Option<string>,
) {
	const folium = yield* Folium;
	const { organizations } = yield* readNow(folium.Session({}));
	const projects = organizations.flatMap(({ projects }) => projects);
	const matches = Option.match(wanted, {
		onNone: () => projects,
		onSome: (project) =>
			projects.filter(({ id, name }) => id === project || name === project),
	});
	const [match, ...others] = matches;
	if (match === undefined || others.length > 0) {
		const choices = projects.map(({ id, name }) => `${name} (${id})`);
		return yield* new CliFailure({
			code: match === undefined ? "not_found" : "bad_usage",
			message: `Pick a project with --project: ${choices.join(", ")}`,
			next: [],
		});
	}
	return yield* readNow(folium.Project({ projectId: match.id }));
});
