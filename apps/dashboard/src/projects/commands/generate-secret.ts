import { Effect, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { Command } from "effect/ui";

export const GenerateSecret = Command.make(
	"GenerateSecret",
	{ args: { length: Schema.Int } },
	({ length }) =>
		Effect.sync(() =>
			SecureRandom.randomHexUnsafe(Math.ceil(length / 2)).slice(0, length),
		),
);
