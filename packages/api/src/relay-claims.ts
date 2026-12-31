import { Effect, Layer, Redacted } from "effect";
import { Mac, SecureRandom, Signature } from "effect/crypto";
import type { PortProtocol } from "./public-port";

type Claims = {
	readonly serverId: string;
	readonly names: ReadonlyArray<{
		readonly name: string;
		readonly since: number;
	}>;
};

const PUBLIC_KEY_PREFIX = "302a300506032b6570032100";

const Crypto = Layer.mergeAll(
	Mac.layerWebCrypto,
	Signature.layerWebCrypto,
).pipe(Layer.provide(SecureRandom.layerWebCrypto));

const sign = Effect.fnUntraced(function* (
	secret: Redacted.Redacted,
	text: string,
) {
	const mac = yield* Mac.Mac;
	const bytes = Buffer.from(Redacted.value(secret));
	const key = yield* Mac.key(Mac.hmacSha256, bytes);
	return Buffer.from(yield* mac.sign(key, Buffer.from(text)));
});

export const getPortName = (protocol: PortProtocol, publicPort: number) =>
	`${protocol}:${publicPort}`;

export const signClaims = Effect.fn("signClaims")(
	function* (secret: Redacted.Redacted, claims: Claims) {
		const text = JSON.stringify(claims);
		const signed = yield* sign(secret, text);
		return `${signed.toString("hex")}.${text}`;
	},
	Effect.provide(Crypto),
	Effect.orDie,
);

export const getRelayKey = Effect.fn("getRelayKey")(
	function* (secret: Redacted.Redacted) {
		const signature = yield* Signature.Signature;
		const seed = yield* sign(secret, "relay identity");
		const key = yield* Signature.privateKey(Signature.ed25519, seed);
		const publicKey = yield* signature.publicKeyOf(key);
		const bytes = Buffer.from(yield* Signature.toBytes(publicKey));
		return PUBLIC_KEY_PREFIX + bytes.toString("hex");
	},
	Effect.provide(Crypto),
	Effect.orDie,
);
