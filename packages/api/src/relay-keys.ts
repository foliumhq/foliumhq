import { Effect, Layer, Redacted } from "effect";
import { Aead, Mac, SecureRandom, Signature } from "effect/crypto";

const PUBLIC_KEY_PREFIX = "302a300506032b6570032100";

const Crypto = Layer.mergeAll(
	Aead.layerWebCrypto,
	Mac.layerWebCrypto,
	Signature.layerWebCrypto,
).pipe(Layer.provideMerge(SecureRandom.layerWebCrypto));

const sign = Effect.fnUntraced(function* (
	secret: Redacted.Redacted,
	text: string,
) {
	const mac = yield* Mac.Mac;
	const bytes = Buffer.from(Redacted.value(secret));
	const key = yield* Mac.key(Mac.hmacSha256, bytes);
	return Buffer.from(yield* mac.sign(key, Buffer.from(text)));
});

export const signText = Effect.fn("signText")(
	function* (secret: Redacted.Redacted, text: string) {
		const signature = yield* sign(secret, text);
		return signature.toString("hex");
	},
	Effect.provide(Crypto),
	Effect.orDie,
);

export const sealRoutes = Effect.fn("sealRoutes")(
	function* (secret: Redacted.Redacted, challenge: string, routes: string) {
		const aead = yield* Aead.Aead;
		const key = yield* Aead.key(Aead.aes256Gcm, yield* sign(secret, "routes"));
		const nonce = SecureRandom.randomBytesUnsafe(12);
		const sealed = yield* aead.encrypt(key, Buffer.from(routes), {
			nonce,
			aad: Buffer.from(challenge),
		});
		return Buffer.concat([nonce, sealed]);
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
