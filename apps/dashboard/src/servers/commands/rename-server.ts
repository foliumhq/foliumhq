import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { Schema } from "effect";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { WatchServers } from "../queries/watch-servers";

export class RenameServer extends UiRpc.CommandService<RenameServer>()(
	"servers/RenameServer",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "RenameServer",
		args: {
			organizationId: Schema.String,
			serverId: Schema.String,
			name: Schema.String,
		},
		request: ({ serverId, name }) => ({ payload: { serverId, name } }),
		mode: "queue",
		runGroup: ["serverId"],
		optimistic: ({ organizationId, serverId, name }) => [
			WatchServers.patch({ organizationId }, (servers) =>
				servers.map((server) =>
					server.id === serverId ? { ...server, name } : server,
				),
			),
		],
	},
) {}
