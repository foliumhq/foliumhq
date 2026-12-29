import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

export const CopyText = Command.make(
	"CopyText",
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
			Effect.isSuccess,
		),
);
