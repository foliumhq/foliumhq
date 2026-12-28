import { Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Command } from "effect/ui";

class SignInFailed extends Schema.TaggedError<
	SignInFailed,
	{ readonly brand: unique symbol }
>()("SignInFailed", {}) {}

export class SignInWithPassword extends Command.Service<SignInWithPassword>()(
	"session/SignInWithPassword",
	{
		args: { email: Schema.String, password: Schema.String },
		error: SignInFailed,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = (yield* HttpClient.HttpClient).pipe(
				HttpClient.filterStatusOk,
			);
			const post = (path: string, body: Record<string, string>) =>
				HttpClientRequest.post(path).pipe(
					HttpClientRequest.bodyJsonUnsafe(body),
					client.execute,
				);
			return ({ email, password }) =>
				post("/api/auth/sign-in/email", { email, password }).pipe(
					Effect.catch(() =>
						post("/api/auth/sign-up/email", {
							name: email.split("@")[0] ?? email,
							email,
							password,
						}),
					),
					Effect.mapError(() => new SignInFailed()),
					Effect.asVoid,
				);
		}),
	);
}

export class SignInWithGitHub extends Command.Service<SignInWithGitHub>()(
	"session/SignInWithGitHub",
	{
		args: { callbackUrl: Schema.String },
		success: Schema.Struct({ url: Schema.String }),
		error: SignInFailed,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = (yield* HttpClient.HttpClient).pipe(
				HttpClient.filterStatusOk,
			);
			return ({ callbackUrl }) =>
				HttpClientRequest.post("/api/auth/sign-in/social").pipe(
					HttpClientRequest.bodyJsonUnsafe({
						provider: "github",
						callbackURL: callbackUrl,
					}),
					client.execute,
					Effect.flatMap(
						HttpClientResponse.schemaBodyJson(
							Schema.Struct({ url: Schema.String }),
						),
					),
					Effect.mapError(() => new SignInFailed()),
				);
		}),
	);
}
