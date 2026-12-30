import { Effect, Layer, Redacted } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import type { PortProtocol } from "./public-port";

type Relayed = {
	readonly serverId: string;
	readonly name: string;
};

const Crypto = Mac.layerWebCrypto.pipe(
	Layer.provide(SecureRandom.layerWebCrypto),
);

const getKey = (secret: Redacted.Redacted) =>
	Mac.key(Mac.hmacSha256, Buffer.from(Redacted.value(secret)));

const toBytes = ({ serverId, name }: Relayed) =>
	Buffer.from(`${serverId}\n${name}`);

export const getPortName = (protocol: PortProtocol, publicPort: number) =>
	`${protocol}:${publicPort}`;

export const signPermission = Effect.fn("signPermission")(
	function* (secret: Redacted.Redacted, relayed: Relayed) {
		const mac = yield* Mac.Mac;
		const signed = yield* mac.sign(yield* getKey(secret), toBytes(relayed));
		return Buffer.from(signed).toString("hex");
	},
	Effect.provide(Crypto),
	Effect.orDie,
);

export const isPermitted = Effect.fn("isPermitted")(
	function* (secret: Redacted.Redacted, relayed: Relayed, permission: string) {
		const mac = yield* Mac.Mac;
		const tag = Buffer.from(permission, "hex");
		return yield* mac.verify(yield* getKey(secret), tag, toBytes(relayed));
	},
	Effect.provide(Crypto),
	Effect.orDie,
);
