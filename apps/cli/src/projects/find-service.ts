import type { Project } from "@foliumhq/api/project";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import { CliFailure } from "../cli-failure";

export const serviceArgument = Argument.String("service").pipe(
	Argument.withDescription("Service name, as “folium list” prints it"),
);

export const findService = Effect.fn("findService")(function* (
	{ name: project, services }: Project,
	wanted: string,
) {
	const service = services.find(
		({ id, name }) => id === wanted || name === wanted,
	);
	if (service !== undefined) return service;
	const names = services.map(({ name }) => name).join(", ");
	return yield* new CliFailure({
		code: "not_found",
		message:
			services.length === 0
				? `${project} has no services yet`
				: `There is no service called ${wanted}. ${project} has ${names}`,
		next: [
			services.length === 0 ? "folium deploy <owner/repo>" : "folium list",
		],
	});
});
