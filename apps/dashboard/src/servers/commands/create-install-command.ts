import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateInstallCommand extends Command.Service<CreateInstallCommand>()(
	"servers/CreateInstallCommand",
	{
		args: { organizationId: Schema.String },
		success: Schema.Struct({ command: Schema.String }),
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.CreateInstallCommand(args);
		}),
	);
}
