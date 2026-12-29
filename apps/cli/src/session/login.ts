import { Effect, Option, Schedule, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import {
	FetchHttpClient,
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
} from "effect/http";
import { CliFailure } from "../cli-failure";
import { saveCredentials } from "../credentials";
import { Output } from "../output";
import { openBrowser } from "./open-browser";

const CLIENT_ID = "folium-cli";

const Code = Schema.Struct({
	device_code: Schema.String,
	user_code: Schema.String,
	verification_uri_complete: Schema.String,
	interval: Schema.Finite,
});

const Answer = Schema.Union([
	Schema.Struct({ access_token: Schema.String }),
	Schema.Struct({ error: Schema.String }),
]);

const Session = Schema.Struct({
	user: Schema.Struct({ email: Schema.String }),
});

const requestCode = Effect.fn("requestCode")(function* (url: string) {
	const client = yield* HttpClient.HttpClient;
	return yield* HttpClientRequest.post(`${url}/api/auth/device/code`).pipe(
		HttpClientRequest.bodyJsonUnsafe({ client_id: CLIENT_ID }),
		client.execute,
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.flatMap(HttpClientResponse.schemaBodyJson(Code)),
	);
});

const askForToken = Effect.fn("askForToken")(function* (
	url: string,
	deviceCode: string,
) {
	const client = yield* HttpClient.HttpClient;
	const answer = yield* HttpClientRequest.post(
		`${url}/api/auth/device/token`,
	).pipe(
		HttpClientRequest.bodyJsonUnsafe({
			grant_type: "urn:ietf:params:oauth:grant-type:device_code",
			device_code: deviceCode,
			client_id: CLIENT_ID,
		}),
		client.execute,
		Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer)),
	);
	if ("access_token" in answer) return Option.some(answer.access_token);
	const isWaiting =
		answer.error === "authorization_pending" || answer.error === "slow_down";
	if (isWaiting) return Option.none();
	return yield* new CliFailure({
		code: "login_failed",
		message: "That login link has expired or was already used",
		next: ["folium login"],
	});
});

const finish = Effect.fn("finish")(function* (
	url: string,
	deviceCode: string,
	intervalInSeconds: number,
) {
	const client = yield* HttpClient.HttpClient;
	const output = yield* Output;
	const token = yield* askForToken(url, deviceCode).pipe(
		Effect.repeat({
			until: Option.isSome,
			schedule: Schedule.spaced(`${intervalInSeconds} seconds`),
		}),
		Effect.map(Option.getOrThrow),
	);
	yield* saveCredentials({ url, token });
	const { user } = yield* HttpClientRequest.get(
		`${url}/api/auth/get-session`,
	).pipe(
		HttpClientRequest.bearerToken(token),
		client.execute,
		Effect.flatMap(HttpClientResponse.schemaBodyJson(Session)),
	);
	yield* output.print({ email: user.email, url }, `Logged in as ${user.email}`);
});

export const login = Command.make(
	"login",
	{
		url: Flag.String("url").pipe(
			Flag.withDescription("The address of your Folium, if you host your own"),
			Flag.withSchema(Schema.URLFromString),
			Flag.map(({ origin }) => origin),
			Flag.withDefault("https://app.foliumhq.com"),
		),
		deviceCode: Flag.String("device-code").pipe(
			Flag.withDescription("Finish a login that printed this code"),
			Flag.optional,
		),
	},
	Effect.fn("login")(function* ({ url, deviceCode }) {
		const output = yield* Output;
		if (Option.isSome(deviceCode)) {
			return yield* finish(url, deviceCode.value, 5);
		}

		const code = yield* requestCode(url);
		const link = code.verification_uri_complete;
		if (output.isJson) {
			return yield* output.print(
				{
					status: "waiting_for_person",
					message:
						"Ask the person to open url and approve this code, then run next. It waits until they do",
					url: link,
					code: code.user_code,
					next: [`folium login --url ${url} --device-code ${code.device_code}`],
				},
				link,
			);
		}
		yield* output.progress(
			`Open this page and approve the code ${code.user_code}:\n  ${link}`,
		);
		yield* openBrowser(link);
		yield* finish(url, code.device_code, code.interval);
	}),
).pipe(
	Command.withDescription("Log in through your browser"),
	Command.withExamples([
		{ command: "folium login" },
		{
			command: "folium login --url https://folium.example.com",
			description: "Use a Folium you host yourself",
		},
	]),
	Command.provide(FetchHttpClient.layer),
);
