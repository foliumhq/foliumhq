import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

export const OpenUrl = Command.make(
	"OpenUrl",
	{
		args: {
			url: Schema.String,
			target: Schema.Literals(["_blank", "_self"]),
		},
	},
	({ url, target }) =>
		Effect.sync(() => void window.open(url, target, "noopener")),
);
