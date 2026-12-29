import { Live, Reader, Writer } from "@foliumhq/live/live";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { asc, desc } from "drizzle-orm";
import {
	Clock,
	Context,
	Effect,
	Layer,
	Option,
	Redacted,
	Ref,
	Schema,
} from "effect";
import { KeyFormat, Mac, SecureRandom, Signature } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ServerConfig } from "../config";
import { users } from "../db/auth-tables";
import { gitHubApps } from "../db/github-tables";

const Credentials = Schema.Struct({
	client_id: Schema.String,
	client_secret: Schema.RedactedFromValue(Schema.String),
	pem: Schema.RedactedFromValue(Schema.String),
	webhook_secret: Schema.NullOr(Schema.RedactedFromValue(Schema.String)),
});
const StoredCredentials = Schema.fromJsonString(Credentials);

type Keys = {
	readonly privateKey: Redacted.Redacted;
	readonly webhookSecret: Redacted.Redacted | null;
};

type App = {
	readonly clientId: string;
	readonly clientSecret: Redacted.Redacted;
	readonly keys: Option.Option<Keys>;
};

const toApp = (credentials: typeof Credentials.Type): App => ({
	clientId: credentials.client_id,
	clientSecret: credentials.client_secret,
	keys: Option.some({
		privateKey: credentials.pem,
		webhookSecret: credentials.webhook_secret,
	}),
});

const toJwtPart = (value: object) =>
	Buffer.from(JSON.stringify(value)).toString("base64url");

const make = Effect.gen(function* () {
	const live = yield* Live;
	const http = yield* HttpClient.HttpClient;
	const signature = yield* Signature.Signature;
	const mac = yield* Mac.Mac;
	const { gitHub, gitHubKeys, authSecret } = yield* ServerConfig;
	const key = Redacted.value(authSecret);

	const readSaved = Effect.gen(function* () {
		const [saved] = yield* live.read(
			Effect.flatMap(Reader, (db) =>
				db
					.select()
					.from(gitHubApps)
					.orderBy(desc(gitHubApps.createdAt))
					.limit(1),
			),
		);
		if (saved === undefined) return Option.none();
		const json = yield* Effect.tryPromise(() =>
			symmetricDecrypt({ key, data: saved.encryptedCredentials }),
		);
		return Option.some(
			toApp(yield* Schema.decodeEffect(StoredCredentials)(json)),
		);
	}).pipe(
		Effect.catch((error) =>
			Effect.logError(
				"Couldn’t read the saved GitHub App. Did AUTH_SECRET change?",
				error,
			).pipe(Effect.as(Option.none())),
		),
	);

	const app = yield* Ref.make<Option.Option<App>>(
		Option.isSome(gitHub)
			? Option.some({ ...gitHub.value, keys: gitHubKeys })
			: yield* readSaved,
	);
	const current = Ref.get(app);
	const keys = Effect.map(
		current,
		Option.flatMap((app) => app.keys),
	);

	const makeJwt = Effect.gen(function* () {
		const { clientId, keys } = yield* Effect.fromOption(yield* current);
		const { privateKey } = yield* Effect.fromOption(keys);
		const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
		const header = toJwtPart({ alg: "RS256", typ: "JWT" });
		const claims = toJwtPart({ iss: clientId, iat: now - 60, exp: now + 540 });
		const signingKey = yield* KeyFormat.decodePrivate(
			KeyFormat.pem(KeyFormat.pkcs1),
			Signature.rsaPkcs1v15Sha256,
			Redacted.value(privateKey),
		);
		const signed = yield* signature.sign(
			signingKey,
			Buffer.from(`${header}.${claims}`),
		);
		const encoded = Buffer.from(signed).toString("base64url");
		return Redacted.make(`${header}.${claims}.${encoded}`);
	});

	const isFromGitHub = Effect.fn("GitHubApp.isFromGitHub")(
		function* (body: Uint8Array, header: string) {
			const { webhookSecret } = yield* Effect.fromOption(yield* keys);
			if (webhookSecret === null) return false;
			const key = yield* Mac.key(
				Mac.hmacSha256,
				Buffer.from(Redacted.value(webhookSecret)),
			);
			const tag = Buffer.from(header.replace("sha256=", ""), "hex");
			return yield* mac.verify(key, tag, body);
		},
		Effect.orElseSucceed(() => false),
	);

	const canCreate = Effect.fn("GitHubApp.canCreate")(function* (
		userId: string | null,
	) {
		if (Option.isSome(yield* current)) return false;
		const [first] = yield* live.read(
			Effect.flatMap(Reader, (db) =>
				db.select().from(users).orderBy(asc(users.createdAt)).limit(1),
			),
		);
		return first === undefined || first.id === userId;
	});

	const create = Effect.fn("GitHubApp.create")(function* (code: string) {
		const credentials = yield* HttpClientRequest.post(
			`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,
		).pipe(
			HttpClientRequest.setHeader("user-agent", "folium"),
			http.execute,
			Effect.flatMap(HttpClientResponse.filterStatusOk),
			Effect.flatMap(HttpClientResponse.schemaBodyJson(Credentials)),
		);
		const data = yield* Schema.encodeEffect(StoredCredentials)(credentials);
		const encryptedCredentials = yield* Effect.tryPromise(() =>
			symmetricEncrypt({ key, data }),
		);
		yield* live.mutation(
			Effect.flatMap(Writer, (db) =>
				db
					.insert(gitHubApps)
					.values({ clientId: credentials.client_id, encryptedCredentials }),
			),
		);
		yield* Ref.set(app, Option.some(toApp(credentials)));
	});

	return { current, keys, makeJwt, isFromGitHub, canCreate, create };
});

export class GitHubApp extends Context.Service<
	GitHubApp,
	Effect.Success<typeof make>
>()("server/github/GitHubApp") {
	static readonly layer = Layer.effect(GitHubApp, make).pipe(
		Layer.provide([Signature.layerWebCrypto, Mac.layerWebCrypto]),
		Layer.provide(SecureRandom.layerWebCrypto),
	);
}
