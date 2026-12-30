import { Effect, Layer, Redacted } from "effect";
import { Mac, SecureRandom } from "effect/crypto";

type RelayedDomain = {
	readonly serverId: string;
	readonly name: string;
};

const Crypto = Mac.layerWebCrypto.pipe(
	Layer.provide(SecureRandom.layerWebCrypto),
);

const getKey = (secret: Redacted.Redacted) =>
	Mac.key(Mac.hmacSha256, Buffer.from(Redacted.value(secret)));

const toBytes = ({ serverId, name }: RelayedDomain) =>
	Buffer.from(`${serverId}\n${name}`);

export const signPermission = Effect.fn("signPermission")(
	function* (secret: Redacted.Redacted, domain: RelayedDomain) {
		const mac = yield* Mac.Mac;
		const signed = yield* mac.sign(yield* getKey(secret), toBytes(domain));
		return Buffer.from(signed).toString("hex");
	},
	Effect.provide(Crypto),
	Effect.orDie,
);

export const isPermitted = Effect.fn("isPermitted")(
	function* (
		secret: Redacted.Redacted,
		domain: RelayedDomain,
		permission: string,
	) {
		const mac = yield* Mac.Mac;
		const tag = Buffer.from(permission, "hex");
		return yield* mac.verify(yield* getKey(secret), tag, toBytes(domain));
	},
	Effect.provide(Crypto),
	Effect.orDie,
);
