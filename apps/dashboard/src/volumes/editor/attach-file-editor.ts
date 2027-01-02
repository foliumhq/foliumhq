import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

export const AttachFileEditor = Mount.makeStream(
	"AttachFileEditor",
	{
		args: {
			label: Schema.String,
			path: Schema.String,
			text: Schema.NullOr(Schema.String),
			hasLineNumbers: Schema.Boolean,
		},
	},
	(node: HTMLElement, options, changes) =>
		Stream.callback<string>(
			Effect.fnUntraced(function* (queue) {
				const { createFileEditor } = yield* Effect.tryPromise(
					() => import("./create-file-editor"),
				).pipe(Effect.orDie);
				const editor = yield* Effect.acquireRelease(
					Effect.sync(() =>
						createFileEditor(node, {
							...options,
							text: options.text ?? "",
							onChange: (text) => Queue.offerUnsafe(queue, text),
						}),
					),
					({ destroy }) => Effect.sync(destroy),
				);
				const follow = <A>(
					select: (next: typeof options) => A,
					apply: (value: A) => void,
				) =>
					changes.pipe(
						Stream.map(select),
						Stream.changes,
						Stream.runForEach((value) => Effect.sync(() => apply(value))),
						Effect.forkScoped,
					);
				yield* follow(
					({ text }) => text,
					(text) => {
						if (text !== null) editor.setSaved(text);
					},
				);
				yield* follow(({ path }) => path, editor.setPath);
				yield* follow(
					({ hasLineNumbers }) => hasLineNumbers,
					editor.setLineNumbers,
				);
			}),
		),
);
