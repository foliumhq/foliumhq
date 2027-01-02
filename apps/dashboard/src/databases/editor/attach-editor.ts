import { DatabaseTable } from "@foliumhq/api/database";
import { DatabaseEngine } from "@foliumhq/api/project";
import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";

export const EditorEvent = UiSchema.TaggedEnum({
	Changed: { text: Schema.String },
	Selected: { text: Schema.String },
	RequestedRun: { text: Schema.String },
});
type EditorEvent = typeof EditorEvent.Type;

export const OpenedTable = Schema.Struct({
	reference: Schema.String,
	clicks: Schema.Finite,
});
type OpenedTable = typeof OpenedTable.Type;

export const getOpenedText = ({ reference }: OpenedTable) =>
	`select * from ${reference} limit 100`;

export const AttachEditor = Mount.makeStream(
	"AttachEditor",
	{
		args: {
			text: Schema.String,
			opened: Schema.NullOr(OpenedTable),
			label: Schema.String,
			engine: DatabaseEngine,
			tables: Schema.Array(DatabaseTable),
		},
	},
	(node: HTMLElement, options, changes) =>
		Stream.callback<EditorEvent>(
			Effect.fnUntraced(function* (queue) {
				const { createEditor } = yield* Effect.tryPromise(
					() => import("./create-editor"),
				).pipe(Effect.orDie);
				const editor = yield* Effect.acquireRelease(
					Effect.sync(() =>
						createEditor(node, {
							...options,
							onChange: (text) =>
								Queue.offerUnsafe(queue, EditorEvent.Changed({ text })),
							onSelect: (text) =>
								Queue.offerUnsafe(queue, EditorEvent.Selected({ text })),
							onRun: (text) =>
								Queue.offerUnsafe(queue, EditorEvent.RequestedRun({ text })),
						}),
					),
					({ destroy }) => Effect.sync(destroy),
				);
				yield* changes.pipe(
					Stream.map(({ opened }) => opened),
					Stream.changes,
					Stream.runForEach((opened) =>
						Effect.sync(() => {
							if (opened !== null) editor.setText(getOpenedText(opened));
						}),
					),
					Effect.forkScoped,
				);
				yield* changes.pipe(
					Stream.map(({ tables }) => tables),
					Stream.changes,
					Stream.runForEach((tables) =>
						Effect.sync(() => editor.setTables(tables)),
					),
					Effect.forkScoped,
				);
			}),
		),
);
