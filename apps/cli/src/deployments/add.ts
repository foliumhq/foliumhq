import { DatabaseEngine } from "@foliumhq/api/project";
import { Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";
import { Folium } from "../folium";
import { openProject, projectFlag } from "../projects/open-project";
import { finishDeploy, waitFlag } from "./wait-for-services";

export const add = Command.make(
	"add",
	{
		what: Argument.String("what").pipe(
			Argument.withDescription(
				"postgres, redis, or a Docker image like nginx:latest",
			),
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("add")(function* ({ what, project: wanted, wait }) {
		const folium = yield* Folium;
		const { id: projectId, services } = yield* openProject(wanted);
		const existing = services.map(({ id }) => id);
		const isDatabase = Schema.is(DatabaseEngine)(what);
		yield* isDatabase
			? folium.AddDatabase({ projectId, engine: what })
			: folium.AddImage({ projectId, image: what });
		yield* finishDeploy(wait, {
			projectId,
			isOurs: ({ id, source }) =>
				!existing.includes(id) &&
				((source._tag === "Database" && source.engine === what) ||
					(source._tag === "Image" && source.image === what)),
		});
	}),
).pipe(
	Command.withDescription("Add a database or a Docker image"),
	Command.withExamples([
		{ command: "folium add postgres" },
		{ command: "folium add ghcr.io/acme/worker:2" },
	]),
	Command.provide(Folium.layer),
);
