import { CONNECTION_HELP_URL, type ServerLink } from "@foliumhq/api/server";
import { Effect, Option, Stream } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import {
	findOrganizationId,
	organizationFlag,
} from "../organizations/find-organization";
import { Output } from "../output";
import { projectFlag } from "../projects/open-project";
import { findServer } from "./find-server";

export const connectServers = Command.make(
	"connect",
	{
		server: Argument.String("server").pipe(
			Argument.withDescription("Server name or id"),
		),
		other: Argument.String("other").pipe(
			Argument.withDescription("The server it should reach"),
		),
		project: projectFlag,
		organization: organizationFlag,
	},
	Effect.fn("servers.connect")(function* ({
		server,
		other,
		project,
		organization,
	}) {
		const folium = yield* Folium;
		const output = yield* Output;
		const organizationId = yield* findOrganizationId(organization, project);
		const servers = yield* readNow(folium.Servers({ organizationId }));
		const first = yield* findServer(servers, server);
		const second = yield* findServer(servers, other);
		yield* folium.ConnectServers({ serverId: first.id, otherId: second.id });

		const links = folium.ServerLinks({ organizationId });
		const isPair = ({ serverIds }: ServerLink) =>
			serverIds.includes(first.id) && serverIds.includes(second.id);
		const connected = yield* links.pipe(
			Stream.flattenIterable,
			Stream.filter((link) => isPair(link) && link.status === "connected"),
			Stream.runHead,
			Effect.timeoutOption("2 minutes"),
			Effect.map(Option.flatten),
		);
		const names = `${first.name} and ${second.name}`;
		if (Option.isNone(connected)) {
			const link = (yield* readNow(links)).find(isPair);
			const problem =
				link?.problem?.message ??
				`${names} can’t connect. Check that both are online and up to date`;
			return yield* new CliFailure({
				code: "not_connected",
				message: `${problem}. Learn more: ${CONNECTION_HELP_URL}`,
				next: ["folium servers list"],
			});
		}
		yield* output.print(
			{ status: "connected", servers: [first.name, second.name] },
			`${names} are connected`,
		);
	}),
).pipe(
	Command.withDescription(
		"Connect two servers directly, before anything runs on both",
	),
	Command.withExamples([{ command: "folium servers connect tokyo-1 home" }]),
	Command.provide(Folium.layer),
);
