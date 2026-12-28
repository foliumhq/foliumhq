import { createAuthClient } from "better-auth/client";
import { Effect, Redacted, Schema } from "effect";
import { Command, Query } from "effect/ui";

const auth = createAuthClient();
export const Secret = Schema.Redacted(Schema.String);

export class GetSession extends Query.Service<GetSession>()("auth/GetSession", {
	args: {},
	staleTime: "30 seconds",
	success: Schema.NullOr(
		Schema.Struct({ id: Schema.String, email: Schema.String }),
	),
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.tryPromise({
				try: async () => {
					const { data, error } = await auth.getSession();
					if (error) throw error;
					return data ? { id: data.session.id, email: data.user.email } : null;
				},
				catch: () => "Couldn’t connect to Folium.",
			}),
		),
	);
}

export class SignIn extends Command.Service<SignIn>()("auth/SignIn", {
	args: {
		email: Schema.String,
		password: Secret,
		invite: Schema.NullOr(Secret),
	},
	error: Schema.String,
	invalidates: () => [GetSession.entry({})],
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(
			Effect.fnUntraced(function* ({ email, password, invite }) {
				const credentials = { email, password: Redacted.value(password) };
				const result = yield* Effect.tryPromise({
					try: async () =>
						invite
							? auth.signUp.email(
									{ ...credentials, name: email },
									{ headers: { "x-folium-invite": Redacted.value(invite) } },
								)
							: auth.signIn.email(credentials),
					catch: () => "Couldn’t connect to Folium.",
				});
				if (result.error)
					return yield* Effect.fail(
						invite
							? "Check the invite code and email."
							: "Check your email and password.",
					);
			}),
		),
	);
}

export class SignOut extends Command.Service<SignOut>()("auth/SignOut", {
	args: {},
	error: Schema.String,
	invalidates: () => [GetSession.entry({})],
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.tryPromise({
				try: async () => {
					const { error } = await auth.signOut();
					if (error) throw error;
				},
				catch: () => "Couldn’t sign out.",
			}),
		),
	);
}
