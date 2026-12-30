import { Live, Reader, Writer } from "@foliumhq/live/live";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { Clock, Effect, Redacted, Schema } from "effect";
import { ServerConfig } from "../config";
import { hostAccounts } from "../db/hosting-tables";
import { PlanetScale } from "./planet-scale";

const SavedTokens = Schema.fromJsonString(
	Schema.Struct({
		accessToken: Schema.String,
		refreshToken: Schema.String,
		expiresAt: Schema.Finite,
	}),
);

type NewTokens = {
	readonly access_token: string;
	readonly refresh_token: string;
	readonly expires_in: number;
};

export const findAccount = Effect.fn("findAccount")(function* (
	organizationId: string,
) {
	const db = yield* Reader;
	const [account] = yield* db
		.select()
		.from(hostAccounts)
		.where(
			and(
				eq(hostAccounts.organizationId, organizationId),
				eq(hostAccounts.host, "planetscale"),
			),
		);
	return account;
});

export const saveAccount = Effect.fn("saveAccount")(function* (
	organizationId: string,
	tokens: NewTokens,
) {
	const live = yield* Live;
	const { authSecret } = yield* ServerConfig;
	const now = yield* Clock.currentTimeMillis;
	const data = yield* Schema.encodeEffect(SavedTokens)({
		accessToken: tokens.access_token,
		refreshToken: tokens.refresh_token,
		expiresAt: now + tokens.expires_in * 1000,
	});
	const encryptedTokens = yield* Effect.tryPromise(() =>
		symmetricEncrypt({ key: Redacted.value(authSecret), data }),
	);
	yield* live.mutation(
		Effect.flatMap(Writer, (db) =>
			db
				.insert(hostAccounts)
				.values({ organizationId, host: "planetscale", encryptedTokens })
				.onConflictDoUpdate({
					target: [hostAccounts.organizationId, hostAccounts.host],
					set: { encryptedTokens },
				}),
		),
	);
});

export const forgetAccount = Effect.fn("forgetAccount")(function* (
	organizationId: string,
) {
	const live = yield* Live;
	yield* live.mutation(
		Effect.flatMap(Writer, (db) =>
			db
				.delete(hostAccounts)
				.where(eq(hostAccounts.organizationId, organizationId)),
		),
	);
});

export const getAccessToken = Effect.fn("getAccessToken")(function* (
	organizationId: string,
) {
	const live = yield* Live;
	const planetScale = yield* PlanetScale;
	const { authSecret } = yield* ServerConfig;
	const account = yield* Effect.fromNullishOr(
		yield* live.read(findAccount(organizationId)),
	);
	const json = yield* Effect.tryPromise(() =>
		symmetricDecrypt({
			key: Redacted.value(authSecret),
			data: account.encryptedTokens,
		}),
	);
	const saved = yield* Schema.decodeEffect(SavedTokens)(json);
	const now = yield* Clock.currentTimeMillis;
	if (saved.expiresAt - now > 3_600_000) return saved.accessToken;

	const tokens = yield* planetScale.refresh(saved.refreshToken);
	yield* saveAccount(organizationId, tokens);
	return tokens.access_token;
});
