import { OrganizationName } from "@foliumhq/api/organization";
import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findOrganization } from "./find-organization";

const organizationArgument = Argument.String("organization").pipe(
	Argument.withDescription("Organization name or id"),
);
const nameArgument = Argument.String("name").pipe(
	Argument.withSchema(OrganizationName),
	Argument.withDescription("A name, up to 60 characters"),
);

const list = Command.make(
	"list",
	{},
	Effect.fn("organizations.list")(function* () {
		const folium = yield* Folium;
		const output = yield* Output;
		const { organizations } = yield* readNow(folium.Session({}));
		yield* output.print(
			{ organizations },
			formatTable(organizations.map(({ name, role, id }) => [name, role, id])),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List your organizations and your role in each"),
	Command.provide(Folium.layer),
);

const create = Command.make(
	"create",
	{ name: nameArgument },
	Effect.fn("organizations.create")(function* ({ name }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { organizationId: id } = yield* folium.CreateOrganization({ name });
		const next = `folium members invite --organization ${id}`;
		yield* output.print(
			{ organization: { id, name }, next: [next] },
			`Created ${name}. Invite someone with ${next}`,
		);
	}),
).pipe(
	Command.withDescription("Create an organization"),
	Command.withExamples([{ command: "folium organizations create acme" }]),
	Command.provide(Folium.layer),
);

const rename = Command.make(
	"rename",
	{ organization: organizationArgument, name: nameArgument },
	Effect.fn("organizations.rename")(function* ({ organization, name }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const found = yield* findOrganization(Option.some(organization));
		yield* folium.RenameOrganization({ organizationId: found.id, name });
		yield* output.print(
			{ status: "renamed", id: found.id, name },
			`Renamed ${found.name} to ${name}`,
		);
	}),
).pipe(
	Command.withDescription("Rename an organization"),
	Command.provide(Folium.layer),
);

const remove = Command.make(
	"delete",
	{ organization: organizationArgument },
	Effect.fn("organizations.delete")(function* ({ organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id, name } = yield* findOrganization(Option.some(organization));
		yield* folium.DeleteOrganization({ organizationId: id });
		yield* output.print({ status: "deleted", id, name }, `Deleted ${name}`);
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription(
		"Delete an organization. Its projects and servers have to be deleted first",
	),
	Command.withShortDescription("Delete an empty organization"),
	Command.provide(Folium.layer),
);

export const organizations = Command.make("organizations").pipe(
	Command.withDescription("Create, rename and delete organizations"),
	Command.withSubcommands([list, create, rename, remove]),
);
