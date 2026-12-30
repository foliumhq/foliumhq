import type { ProjectStatus } from "@foliumhq/api/project";
import { ProjectName } from "@foliumhq/api/project";
import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import {
	findOrganization,
	organizationFlag,
} from "../organizations/find-organization";
import { Output } from "../output";
import { openProject } from "./open-project";

const labels: Record<ProjectStatus, string> = {
	idle: "Not deployed",
	deploying: "Deploying",
	live: "Live",
	failed: "Failed",
};

const projectArgument = Argument.String("project").pipe(
	Argument.withDescription("Project name or id"),
);
const nameArgument = Argument.String("name").pipe(
	Argument.withSchema(ProjectName),
	Argument.withDescription("A name, up to 60 characters"),
);

const list = Command.make(
	"list",
	{},
	Effect.fn("projects.list")(function* () {
		const folium = yield* Folium;
		const output = yield* Output;
		const { organizations } = yield* readNow(folium.Session({}));
		const found = yield* Effect.forEach(organizations, (organization) =>
			readNow(folium.Projects({ organizationId: organization.id })).pipe(
				Effect.map((projects) =>
					projects.map(({ id, name, status, detail }) => ({
						id,
						name,
						organization: organization.name,
						status,
						detail,
					})),
				),
			),
		);
		const projects = found.flat();
		yield* output.print(
			{ projects },
			projects.length === 0
				? "No projects yet. Run folium projects create <name>"
				: formatTable(
						projects.map(({ name, organization, status, detail }) => [
							name,
							organization,
							labels[status],
							detail,
						]),
					),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List projects with their status"),
	Command.provide(Folium.layer),
);

const create = Command.make(
	"create",
	{ name: nameArgument, organization: organizationFlag },
	Effect.fn("projects.create")(function* ({ name, organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: organizationId } = yield* findOrganization(organization);
		const { projectId } = yield* folium.CreateProject({
			organizationId,
			start: { _tag: "Empty", name },
		});
		const project = yield* readNow(folium.Project({ projectId }));
		const next = `folium deploy --project ${projectId}`;
		yield* output.print(
			{ project: { id: projectId, name: project.name }, next: [next] },
			`Created ${project.name}. Put a repo in it with ${next}`,
		);
	}),
).pipe(
	Command.withDescription("Create an empty project"),
	Command.withExamples([{ command: "folium projects create blog" }]),
	Command.provide(Folium.layer),
);

const rename = Command.make(
	"rename",
	{ project: projectArgument, name: nameArgument },
	Effect.fn("projects.rename")(function* ({ project: wanted, name }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(Option.some(wanted));
		yield* folium.RenameProject({ projectId: project.id, name });
		yield* output.print(
			{ status: "renamed", id: project.id, name },
			`Renamed ${project.name} to ${name}`,
		);
	}),
).pipe(
	Command.withDescription("Rename a project"),
	Command.withExamples([{ command: "folium projects rename blog journal" }]),
	Command.provide(Folium.layer),
);

const remove = Command.make(
	"delete",
	{ project: projectArgument },
	Effect.fn("projects.delete")(function* ({ project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id, name } = yield* openProject(Option.some(wanted));
		yield* folium.DeleteProject({ projectId: id });
		yield* output.print({ status: "deleted", id, name }, `Deleted ${name}`);
	}),
).pipe(
	Command.withDescription(
		"Delete a project and stop its services. Database files stay on your servers",
	),
	Command.withShortDescription("Delete a project"),
	Command.provide(Folium.layer),
);

export const projects = Command.make("projects").pipe(
	Command.withDescription("Create, rename and delete projects"),
	Command.withSubcommands([list, create, rename, remove]),
);
