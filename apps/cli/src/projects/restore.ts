import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { findOne } from "../find-one";
import { Folium, readNow } from "../folium";
import { formatDay } from "../format-day";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { openProject, projectFlag } from "./open-project";

export const restore = Command.make(
	"restore",
	{
		service: Argument.String("service").pipe(
			Argument.withDescription(
				"Deleted service. Leave it out to list what can be restored",
			),
			Argument.optional,
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("restore")(function* ({ service, project: wanted, wait }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: projectId } = yield* openProject(wanted);
		const deleted = yield* readNow(folium.DeletedServices({ projectId }));
		if (Option.isNone(service)) {
			return yield* output.print(
				{ deleted },
				deleted.length === 0
					? "Nothing to restore"
					: formatTable(
							deleted.map(({ name, id, purgeAt }) => [
								name,
								`until ${formatDay(purgeAt)}`,
								id,
							]),
						),
			);
		}
		const { id, name: oldName } = yield* findOne(
			deleted,
			service.value,
			new CliFailure({
				code: "not_found",
				message: `There is no deleted service called ${service.value}`,
				next: ["folium restore"],
			}),
		);
		const { name } = yield* folium.RestoreService({ serviceId: id });
		if (name !== oldName) {
			yield* output.progress(`${oldName} is taken, so it’s now ${name}`);
		}
		yield* finishDeploy(wait, { projectId, isOurs: (item) => item.id === id });
	}),
).pipe(
	Command.withDescription("Bring back a deleted service, with its data"),
	Command.withExamples([
		{ command: "folium restore", description: "List what can be restored" },
		{ command: "folium restore postgres" },
	]),
	Command.provide(Folium.layer),
);
