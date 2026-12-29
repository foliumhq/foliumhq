import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { findOne } from "../find-one";
import { Folium, readNow } from "../folium";
import { formatDay } from "../format-day";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findOrganization } from "../projects/find-organization";
import { projectFlag } from "../projects/open-project";

export const restoreServer = Command.make(
	"restore",
	{
		server: Argument.String("server").pipe(
			Argument.withDescription(
				"Deleted server. Leave it out to list what can be restored",
			),
			Argument.optional,
		),
		project: projectFlag,
	},
	Effect.fn("servers.restore")(function* ({ server, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const organizationId = yield* findOrganization(wanted);
		const deleted = yield* readNow(folium.DeletedServers({ organizationId }));
		if (Option.isNone(server)) {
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
		const { id, name } = yield* findOne(
			deleted,
			server.value,
			new CliFailure({
				code: "not_found",
				message: `There is no deleted server called ${server.value}`,
				next: ["folium servers restore"],
			}),
		);
		yield* folium.RestoreServer({ serverId: id });
		yield* output.print(
			{
				status: "restored",
				server: name,
				id,
				next: ["folium servers list", "folium list"],
			},
			`Restored ${name}. Its databases start once it’s online`,
		);
	}),
).pipe(
	Command.withDescription("Bring back a deleted server, with its databases"),
	Command.provide(Folium.layer),
);
