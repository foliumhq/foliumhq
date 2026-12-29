import { Effect, Option } from "effect";
import { Command } from "effect/cli";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { loadCredentials, removeCredentials } from "../credentials";
import { Output } from "../output";

export const logout = Command.make(
	"logout",
	{},
	Effect.fn("logout")(function* () {
		const output = yield* Output;
		const client = yield* HttpClient.HttpClient;
		const credentials = yield* loadCredentials;
		if (Option.isSome(credentials)) {
			const { url, token } = credentials.value;
			yield* HttpClientRequest.post(`${url}/api/auth/sign-out`).pipe(
				HttpClientRequest.bearerToken(token),
				client.execute,
				Effect.timeout("10 seconds"),
				Effect.ignore,
			);
		}
		yield* removeCredentials;
		yield* output.print({ status: "logged_out" }, "Logged out");
	}),
).pipe(
	Command.withDescription("Log out and forget this machine’s login"),
	Command.provide(FetchHttpClient.layer),
);
