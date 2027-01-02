import { Config, Schema } from "effect";

export const RelayConfig = Config.option(
	Config.all({
		addresses: Config.Array(Schema.Trim, "RELAY_ADDRESS"),
		hosts: Config.Array(Schema.Trim, "RELAY_HOST").pipe(Config.withDefault([])),
		secret: Config.Redacted("RELAY_SECRET"),
	}).pipe(
		Config.map(({ addresses, hosts, secret }) => ({
			relays: addresses.map((address, index) => ({
				address,
				host: hosts[index] ?? address,
			})),
			secret,
		})),
	),
);

export const DiscoveryConfig = Config.Array(
	Schema.Trim,
	"DISCOVERY_ADDRESSES",
).pipe(
	Config.withDefault(["stun.cloudflare.com:3478", "stun.l.google.com:19302"]),
	Config.map((addresses) => addresses.filter((address) => address !== "")),
);

export const ServerConfig = Config.all({
	publicUrl: Config.URL("PUBLIC_URL"),
	apiUrl: Config.URL("API_URL").pipe(
		Config.orElse(() => Config.URL("PUBLIC_URL")),
	),
	daemonPath: Config.String("DAEMON_PATH").pipe(
		Config.withDefault("../daemon/target/release/foliumd"),
	),
	dashboardPath: Config.option(Config.String("DASHBOARD_PATH")),
	authSecret: Config.Redacted("AUTH_SECRET"),
	gitHubToken: Config.option(Config.Redacted("GITHUB_TOKEN")),
	boatApiKey: Config.option(Config.Redacted("BOAT_API_KEY")),
	openRouterApiKey: Config.option(Config.Redacted("OPENROUTER_API_KEY")),
	buildEmails: Config.option(Config.String("BUILD_EMAILS")),
	imagesPath: Config.String("IMAGES_PATH").pipe(Config.withDefault("images")),
	buildCache: Config.option(
		Config.all({
			endpoint: Config.URL("BUILD_CACHE_ENDPOINT"),
			bucket: Config.String("BUILD_CACHE_BUCKET"),
			region: Config.String("BUILD_CACHE_REGION").pipe(
				Config.withDefault("auto"),
			),
			accessKeyId: Config.String("BUILD_CACHE_ACCESS_KEY_ID"),
			secretAccessKey: Config.Redacted("BUILD_CACHE_SECRET_ACCESS_KEY"),
		}),
	),
	apps: Config.option(
		Config.all({
			domain: Config.String("APPS_DOMAIN"),
			cloudflareToken: Config.Redacted("CLOUDFLARE_API_TOKEN"),
		}),
	),
	autumn: Config.option(
		Config.all({
			secretKey: Config.Redacted("AUTUMN_SECRET_KEY"),
			webhookSecret: Config.Redacted("AUTUMN_WEBHOOK_SECRET"),
		}),
	),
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
	gitHubKeys: Config.option(
		Config.all({
			privateKey: Config.Redacted("GITHUB_PRIVATE_KEY"),
			webhookSecret: Config.Redacted("GITHUB_WEBHOOK_SECRET"),
		}),
	),
});
