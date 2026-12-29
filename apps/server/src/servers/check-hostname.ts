import * as Action from "@foliumhq/live/action";
import { Writer } from "@foliumhq/live/live";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ServerConfig } from "../config";
import { servers } from "../db/deploy-tables";
import { getFreeServerName } from "./get-free-server-name";

const Judgment = Schema.Struct({
	answers: Schema.Struct({
		isGenerated: Schema.Struct({ noul: Schema.Finite }),
	}),
});

const question = {
	type: "noul",
	instructions:
		"Was this server's `hostname` generated automatically, rather than chosen by a person?",
	criteria: {
		true: "The name was filled in automatically: an IP address, serial number, random ID, creation date, machine size, or the operating system's or hosting provider's default name.",
		false:
			"A person chose the name: a word, place, character, nickname, hardware model, role, project or environment, even when it is short, cryptic or numbered.",
	},
};

export const checkHostname = Action.make("CheckHostname", {
	payload: {
		serverId: Schema.String,
		hostname: Schema.String,
		name: Schema.String,
		hostName: Schema.String,
	},
	success: Schema.Struct({ isGenerated: Schema.Boolean }),
});

export const CheckHostnameLive = checkHostname.toLayer({
	run: Effect.fn("CheckHostname")(function* ({ hostname }) {
		const http = yield* HttpClient.HttpClient;
		const { openRouterApiKey } = yield* ServerConfig;
		if (Option.isNone(openRouterApiKey)) return { isGenerated: false };
		const request = HttpClientRequest.post(
			"https://openrouter.ai/api/v1/systemone",
		).pipe(
			HttpClientRequest.bearerToken(openRouterApiKey.value),
			HttpClientRequest.bodyJsonUnsafe({
				model: "typesafe/jev-1.16",
				state: { hostname },
				questions: { isGenerated: question },
			}),
		);
		const { answers } = yield* http
			.execute(request)
			.pipe(
				Effect.flatMap(HttpClientResponse.filterStatusOk),
				Effect.flatMap(HttpClientResponse.schemaBodyJson(Judgment)),
				Effect.scoped,
				Effect.timeout("15 seconds"),
			);
		return { isGenerated: answers.isGenerated.noul >= 0.7 };
	}),
	onSuccess: Effect.fn("CheckHostname.onSuccess")(function* (
		{ serverId, name, hostName },
		{ isGenerated },
	) {
		if (!isGenerated) return;
		const db = yield* Writer;
		const isUntouched = and(eq(servers.id, serverId), eq(servers.name, name));
		const [server] = yield* db.select().from(servers).where(isUntouched);
		if (server === undefined) return;
		yield* db
			.update(servers)
			.set({ name: yield* getFreeServerName(server.organizationId, hostName) })
			.where(isUntouched);
	}),
	onFailure: () => Effect.void,
});
