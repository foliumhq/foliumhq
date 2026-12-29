import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { Folium } from "../folium";
import { openProject, projectFlag } from "../projects/open-project";
import { findRepo } from "./find-repo";
import { finishDeploy, waitFlag } from "./wait-for-services";

export const deploy = Command.make(
	"deploy",
	{
		repo: Argument.String("repo").pipe(
			Argument.withDescription(
				"GitHub repo as owner/name, or the address of a repo or one of its folders. Defaults to this folder’s origin",
			),
			Argument.optional,
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("deploy")(function* ({ repo: input, project: wanted, wait }) {
		const folium = yield* Folium;
		const { repo, directory, address } = yield* findRepo(input);
		const { id: projectId, services, imports } = yield* openProject(wanted);
		const deployed = services.filter(
			({ source }) =>
				source._tag === "Repo" &&
				source.repo.toLowerCase() === repo.toLowerCase() &&
				(directory === null || source.directory === directory),
		);
		if (deployed.length > 0) {
			yield* Effect.forEach(deployed, ({ id }) =>
				folium.Redeploy({ serviceId: id }),
			);
			return yield* finishDeploy(wait, {
				projectId,
				isOurs: (service) => deployed.some(({ id }) => id === service.id),
			});
		}

		const existing = [...services, ...imports].map(({ id }) => id);
		yield* folium.DeployRepo({ projectId, repo: address });
		yield* finishDeploy(wait, {
			projectId,
			isOurs: ({ id, source }) =>
				source._tag === "Repo" && !existing.includes(id),
			isOurImport: (item) => item.repo === repo && !existing.includes(item.id),
		});
	}),
).pipe(
	Command.withDescription(
		"Deploy a GitHub repo, or deploy it again if it’s already in the project. It takes what is pushed to the default branch, not your local files",
	),
	Command.withShortDescription("Deploy a GitHub repo"),
	Command.withExamples([
		{ command: "folium deploy", description: "Deploy the repo you’re in" },
		{
			command: "folium deploy https://github.com/acme/shop/tree/main/apps/web",
			description: "Deploy one folder of a repo",
		},
	]),
	Command.provide(Folium.layer),
);
