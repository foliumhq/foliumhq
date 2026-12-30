import type { ServerService } from "@foliumhq/api/server";
import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import {
	findOrganizationId,
	organizationFlag,
} from "../organizations/find-organization";
import { Output } from "../output";
import { projectFlag } from "../projects/open-project";
import { findServer } from "./find-server";

const outcomes: Record<ServerService["outcome"], string> = {
	deleted: "Deleted with it, because their data is only there",
	stops: "Stopped until you restore the databases they use",
	moves: "Restarted on another server",
	waits: "Stopped until another server is online",
};

const listNames = (services: ReadonlyArray<ServerService>) =>
	services.map(({ project, name }) => `${name} (${project})`).join(", ");

const describe = (services: ReadonlyArray<ServerService>) => {
	const lines = Object.entries(outcomes).map(([outcome, label]) => {
		const affected = services.filter((service) => service.outcome === outcome);
		return affected.length === 0 ? "" : `${label}: ${listNames(affected)}`;
	});
	return lines.filter((line) => line !== "").join("\n");
};

export const deleteServer = Command.make(
	"delete",
	{
		server: Argument.String("server").pipe(
			Argument.withDescription("Server name or id"),
		),
		withServices: Flag.Boolean("with-services").pipe(
			Flag.withDescription("Delete it even though services run on it"),
			Flag.withDefault(false),
		),
		project: projectFlag,
		organization: organizationFlag,
	},
	Effect.fn("servers.delete")(function* ({
		server,
		withServices,
		project,
		organization,
	}) {
		const folium = yield* Folium;
		const output = yield* Output;
		const organizationId = yield* findOrganizationId(organization, project);
		const servers = yield* readNow(folium.Servers({ organizationId }));
		const { id, name } = yield* findServer(servers, server);
		const services = yield* readNow(folium.ServerServices({ serverId: id }));
		if (services.length > 0 && !withServices) {
			return yield* new CliFailure({
				code: "has_services",
				message: `Services run on ${name}.\n${describe(services)}`,
				next: [`folium servers delete ${id} --with-services`],
			});
		}
		yield* folium.DeleteServer({ serverId: id });
		yield* output.print(
			{
				status: "deleted",
				server: name,
				id,
				services,
				message: "It can be restored for 7 days, with its databases",
				next: [`folium servers restore ${id}`],
			},
			[
				`Deleted ${name}. For 7 days you can bring it back, with its databases:`,
				`  folium servers restore ${name}`,
				describe(services),
			]
				.filter((line) => line !== "")
				.join("\n"),
		);
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription("Delete a server. Restore it for 7 days"),
	Command.provide(Folium.layer),
);
