import { Effect, Option } from "effect";
import { Command, Renderer } from "effect/ui";

export const ReadCaret = Command.make(
	"ReadCaret",
	{ args: { ref: Renderer.Ref } },
	({ ref }) =>
		Effect.map(
			Renderer.Refs.use((refs) => refs.lookup<HTMLTextAreaElement>(ref)),
			Option.match({
				onNone: () => 0,
				onSome: ({ selectionStart }) => selectionStart,
			}),
		),
);
