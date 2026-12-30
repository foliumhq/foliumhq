import {
	Context,
	Data,
	Effect,
	Layer,
	Option,
	Redacted,
	Schedule,
	Schema,
} from "effect";
import {
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
	type HttpMethod,
} from "effect/http";
import { ServerConfig } from "../config";

class PlanetScaleFailed extends Data.TaggedError("PlanetScaleFailed")<{
	readonly message: string;
	readonly status: number;
}> {}

const Tokens = Schema.Struct({
	access_token: Schema.String,
	refresh_token: Schema.String,
	expires_in: Schema.Finite,
});
const Organizations = Schema.Struct({
	data: Schema.Array(Schema.Struct({ name: Schema.String })),
});
const Sizes = Schema.Array(
	Schema.Struct({
		name: Schema.String,
		enabled: Schema.Boolean,
		metal: Schema.Boolean,
		rate: Schema.optional(Schema.NullOr(Schema.Finite)),
	}),
);
const HostedDatabase = Schema.Struct({
	html_url: Schema.String,
	default_branch: Schema.String,
});
type HostedDatabase = typeof HostedDatabase.Type;
const Branch = Schema.Struct({ ready: Schema.Boolean });
const Role = Schema.Struct({
	username: Schema.String,
	password: Schema.String,
	access_host_url: Schema.String,
	database_name: Schema.String,
});
const Problem = Schema.Struct({ message: Schema.String });

type Place = {
	readonly token: string;
	readonly organization: string;
	readonly database: string;
};

const make = Effect.gen(function* () {
	const http = yield* HttpClient.HttpClient;
	const { publicUrl, planetScale } = yield* ServerConfig;
	const redirectUri = new URL("/api/planetscale/done", publicUrl).href;

	const send = <A>(
		request: HttpClientRequest.HttpClientRequest,
		schema: Schema.Codec<A, unknown>,
	) =>
		Effect.gen(function* () {
			const response = yield* http.execute(request);
			if (response.status < 400) {
				return yield* HttpClientResponse.schemaBodyJson(schema)(response);
			}
			const { message } = yield* HttpClientResponse.schemaBodyJson(Problem)(
				response,
			).pipe(
				Effect.orElseSucceed(() => ({ message: `error ${response.status}` })),
			);
			return yield* new PlanetScaleFailed({
				status: response.status,
				message: `PlanetScale said: ${message}`,
			});
		}).pipe(Effect.scoped, Effect.timeout("30 seconds"));

	const call = <A>(
		method: HttpMethod.HttpMethod,
		token: string,
		path: string,
		schema: Schema.Codec<A, unknown>,
		body?: unknown,
	) => {
		const request = HttpClientRequest.make(method)(
			`https://api.planetscale.com/v1/organizations${path}`,
		).pipe(HttpClientRequest.bearerToken(token));
		return send(
			body === undefined
				? request
				: HttpClientRequest.bodyJsonUnsafe(request, body),
			schema,
		);
	};

	const requestTokens = Effect.fnUntraced(function* (
		grant: Readonly<Record<string, string>>,
	) {
		const { clientId, clientSecret } = yield* Effect.fromOption(planetScale);
		return yield* send(
			HttpClientRequest.post("https://auth.planetscale.com/oauth/token").pipe(
				HttpClientRequest.bodyUrlParams({
					client_id: clientId,
					client_secret: Redacted.value(clientSecret),
					...grant,
				}),
			),
			Tokens,
		);
	});

	const findOrganization = Effect.fn("PlanetScale.findOrganization")(function* (
		token: string,
	) {
		const { data } = yield* call("GET", token, "", Organizations);
		const [organization] = data;
		if (organization !== undefined) return organization.name;
		return yield* new PlanetScaleFailed({
			status: 404,
			message: "Your PlanetScale account has no organization yet",
		});
	});

	const findSmallestSize = Effect.fnUntraced(function* ({
		token,
		organization,
	}: Place) {
		const sizes = yield* call(
			"GET",
			token,
			`/${organization}/cluster-size-skus?engine=postgresql&rates=true`,
			Sizes,
		);
		const [smallest] = sizes
			.flatMap(({ name, enabled, metal, rate }) =>
				enabled && !metal && rate != null ? [{ name, rate }] : [],
			)
			.toSorted((a, b) => a.rate - b.rate);
		if (smallest !== undefined) return smallest.name;
		return yield* new PlanetScaleFailed({
			status: 404,
			message: "PlanetScale has no Postgres size for your organization",
		});
	});

	const openDatabase = Effect.fn("PlanetScale.openDatabase")(function* (
		place: Place,
	) {
		const { token, organization, database } = place;
		const path = `/${organization}/databases`;
		const create = Effect.flatMap(findSmallestSize(place), (size) =>
			call("POST", token, path, HostedDatabase, {
				name: database,
				kind: "postgresql",
				major_version: "18",
				cluster_size: size,
				replicas: 0,
			}),
		);
		const opened: HostedDatabase = yield* call(
			"GET",
			token,
			`${path}/${database}`,
			HostedDatabase,
		).pipe(
			Effect.catchTag("PlanetScaleFailed", (error) =>
				error.status === 404 ? create : Effect.fail(error),
			),
		);
		const branch = opened.default_branch;
		yield* call(
			"GET",
			token,
			`${path}/${database}/branches/${branch}`,
			Branch,
		).pipe(
			Effect.repeat({
				schedule: Schedule.spaced("5 seconds"),
				until: ({ ready }) => ready,
			}),
			Effect.timeout("20 minutes"),
		);
		return { url: opened.html_url, branch };
	});

	const createPassword = Effect.fn("PlanetScale.createPassword")(function* (
		{ token, organization, database }: Place,
		branch: string,
	) {
		const role = yield* call(
			"POST",
			token,
			`/${organization}/databases/${database}/branches/${branch}/roles`,
			Role,
			{
				name: "folium",
				inherited_roles: ["postgres"],
				with_replication: true,
			},
		);
		const user = encodeURIComponent(role.username);
		const password = encodeURIComponent(role.password);
		return `postgresql://${user}:${password}@${role.access_host_url}:5432/${role.database_name}?sslmode=require`;
	});

	return {
		getAuthorizeUrl: Option.map(
			planetScale,
			({ clientId }) =>
				(state: string) => {
					const url = new URL("https://auth.planetscale.com/oauth/authorize");
					url.searchParams.set("client_id", clientId);
					url.searchParams.set("redirect_uri", redirectUri);
					url.searchParams.set("state", state);
					return url.href;
				},
		),
		exchange: (code: string) =>
			requestTokens({
				grant_type: "authorization_code",
				code,
				redirect_uri: redirectUri,
			}),
		refresh: (refreshToken: string) =>
			requestTokens({
				grant_type: "refresh_token",
				refresh_token: refreshToken,
			}),
		findOrganization,
		openDatabase,
		createPassword,
	};
});

export class PlanetScale extends Context.Service<
	PlanetScale,
	Effect.Success<typeof make>
>()("server/hosting/PlanetScale") {
	static readonly layer = Layer.effect(PlanetScale, make);
}
