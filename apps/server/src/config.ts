import { Config } from "effect";

export const ServerConfig = Config.all({
	publicUrl: Config.URL("PUBLIC_URL"),
	authSecret: Config.Redacted("AUTH_SECRET"),
	databaseUrl: Config.Redacted("DATABASE_URL"),
	hasPasswordSignIn: Config.Boolean("PASSWORD_SIGN_IN").pipe(
		Config.withDefault(false),
	),
	gitHub: Config.option(
		Config.all({
			clientId: Config.String("GITHUB_CLIENT_ID"),
			clientSecret: Config.Redacted("GITHUB_CLIENT_SECRET"),
		}),
	),
});
