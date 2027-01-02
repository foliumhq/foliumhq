import { CONNECTION_HELP_URL, type Server } from "@foliumhq/api/server";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import {
	findOrganizationId,
	organizationFlag,
} from "../organizations/find-organization";
import { Output } from "../output";
import { projectFlag } from "../projects/open-project";
import { connectServers } from "./connect";
import { deleteServer } from "./delete";
import { findServer } from "./find-server";
import { restoreServer } from "./restore";

const labels: Record<Server["status"], string> = {
	creating: "Creating",
	connecting: "Connecting",
	online: "Online",
	offline: "Offline",
	failed: "Failed",
};

const list = Command.make(
	"list",
	{ project: projectFlag, organization: organizationFlag },
	Effect.fn("servers.list")(function* ({ project, organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const organizationId = yield* findOrganizationId(organization, project);
		const servers = yield* readNow(folium.Servers({ organizationId }));
		const links = yield* readNow(folium.ServerLinks({ organizationId }));
		const refused = yield* readNow(folium.RefusedServers({ organizationId }));
		const table =
			servers.length === 0
				? "No servers yet. Run folium servers add"
				: formatTable(
						servers.map(({ name, status, freePercent, error }) => [
							name,
							error ?? labels[status],
							`${Math.round(freePercent)}% free`,
						]),
					);
		const problems = [
			...links.flatMap(({ problem }) => problem?.message ?? []),
			...refused.map(({ message }) => message),
		];
		const help =
			problems.length === 0 ? [] : [`Learn more: ${CONNECTION_HELP_URL}`];
		yield* output.print(
			{ servers, links, refused },
			[table, ...problems, ...help].join("\n"),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List your servers"),
	Command.provide(Folium.layer),
);

const add = Command.make(
	"add",
	{ project: projectFlag, organization: organizationFlag },
	Effect.fn("servers.add")(function* ({ project, organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const organizationId = yield* findOrganizationId(organization, project);
		const { command, hasRoom } = yield* folium.CreateInstallCommand({
			organizationId,
		});
		if (!hasRoom) {
			const message =
				"Your plan has no room for another server. This only updates one you already added, when you run it there as root";
			return yield* output.print(
				{ command, message, next: ["folium plan show"] },
				`${message}:\n  ${command}`,
			);
		}
		yield* output.print(
			{
				command,
				message: "Run command as root on the server. It works once, for a day",
				next: ["folium servers list"],
			},
			`Run this as root on the server. It works once, for a day:\n  ${command}`,
		);
	}),
).pipe(
	Command.withDescription(
		"Print the command that connects a Linux machine to Folium",
	),
	Command.provide(Folium.layer),
);

const rename = Command.make(
	"rename",
	{
		server: Argument.String("server").pipe(
			Argument.withDescription("Server name or id"),
		),
		name: Argument.String("name").pipe(
			Argument.withDescription("Its new name"),
		),
		project: projectFlag,
		organization: organizationFlag,
	},
	Effect.fn("servers.rename")(function* ({
		server,
		name,
		project,
		organization,
	}) {
		const folium = yield* Folium;
		const output = yield* Output;
		const organizationId = yield* findOrganizationId(organization, project);
		const servers = yield* readNow(folium.Servers({ organizationId }));
		const found = yield* findServer(servers, server);
		yield* folium.RenameServer({ serverId: found.id, name });
		yield* output.print(
			{ status: "renamed", id: found.id, name: name.trim() },
			`${found.name} is now ${name.trim()}`,
		);
	}),
).pipe(
	Command.withDescription("Rename a server"),
	Command.withExamples([{ command: "folium servers rename aws tokyo-1" }]),
	Command.provide(Folium.layer),
);

export const servers = Command.make("servers").pipe(
	Command.withDescription("See, connect, rename and delete servers"),
	Command.withSubcommands([
		list,
		add,
		connectServers,
		rename,
		deleteServer,
		restoreServer,
	]),
);
