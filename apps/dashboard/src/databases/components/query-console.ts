import { QueryResult } from "@foliumhq/api/database";
import { DatabaseEngine } from "@foliumhq/api/project";
import { Button } from "@foliumhq/ui/components/button";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { RunQuery } from "../commands/run-query";
import {
	AttachEditor,
	EditorEvent,
	getOpenedText,
	OpenedTable,
} from "../editor/attach-editor";
import { getQueryError } from "../get-query-error";
import { ListTables } from "../queries/list-tables";
import { QueryDraft } from "../query-draft";
import { Results } from "./results";

const QueryConsoleMessage = UiSchema.TaggedEnum({
	ChangedText: { text: Schema.String },
	SelectedText: { text: Schema.String },
	RequestedRun: { text: Schema.String },
	ChangedOpened: {},
	ClickedCancel: {},
	SucceededRunQuery: { results: Schema.Array(QueryResult) },
	FailedRunQuery: { reason: Schema.String },
});

const QueryConsoleNoDeps = Html.component({
	name: "QueryConsole",
	props: Schema.Struct({
		serviceId: Schema.String,
		engine: DatabaseEngine,
		opened: Schema.NullOr(OpenedTable),
	}),
	model: Schema.Struct({
		selected: Schema.String,
		results: Schema.NullOr(Schema.Array(QueryResult)),
		error: Schema.NullOr(Schema.String),
	}),
	message: QueryConsoleMessage,
	queries: {
		tables: {
			query: ListTables,
			args: ({ props: { serviceId, engine } }) =>
				engine === "postgres" ? { serviceId } : undefined,
		},
	},
	reads: {
		draft: {
			provider: QueryDraft,
			select: (_model, { serviceId }) => serviceId,
		},
	},
}).make({
	init: () => ({ selected: "", results: null, error: null }),
	onPropsChange: ({ opened }, previous) =>
		opened !== null && opened.clicks !== previous.opened?.clicks
			? QueryConsoleMessage.ChangedOpened()
			: undefined,
	update: ($, message) => {
		const { serviceId, opened } = $.props;
		const run = (text: string) =>
			RunQuery.make({ serviceId, text }).pipe(
				Command.match({
					onSuccess: (results) =>
						QueryConsoleMessage.SucceededRunQuery({ results }),
					onFailure: (error) =>
						QueryConsoleMessage.FailedRunQuery({
							reason: getQueryError(error),
						}),
				}),
			);

		return QueryConsoleMessage.match(message, {
			ChangedText: ({ text }) => $.run(QueryDraft.set(serviceId, text)),
			SelectedText: ({ text }) => $.evolve({ selected: text }),
			RequestedRun: ({ text }) =>
				text.trim() === "" ? $.model : $.run(run(text)),
			ChangedOpened: () =>
				opened === null ? $.model : $.run(run(getOpenedText(opened))),
			ClickedCancel: () => $.run(Command.interrupt(RunQuery)),
			SucceededRunQuery: ({ results }) => $.evolve({ results, error: null }),
			FailedRunQuery: ({ reason }) => $.evolve({ error: reason }),
		});
	},
	view: (h, { selected, results, error }) => {
		const { engine, opened } = h.props;
		const tables = AsyncResult.isSuccess(h.queries.tables)
			? h.queries.tables.value
			: [];
		const text = h.reads.draft;
		const isRunning = h.isRunning(RunQuery);

		return h.div.class("console").children(
			h.div.class("console-editor").children(
				h.div.class("console-text").onMount(
					AttachEditor({ text, opened, label: "Query", engine, tables }).pipe(
						Mount.map((event) =>
							EditorEvent.match(event, {
								Changed: (changed) => QueryConsoleMessage.ChangedText(changed),
								Selected: (chosen) => QueryConsoleMessage.SelectedText(chosen),
								RequestedRun: (requested) =>
									QueryConsoleMessage.RequestedRun(requested),
							}),
						),
					),
				),
				isRunning
					? Button(h, {
							variant: "outline",
							size: "sm",
							class: "console-run",
							onPress: QueryConsoleMessage.ClickedCancel(),
						}).children("Cancel")
					: Button(h, {
							size: "sm",
							class: "console-run",
							disabled: text.trim() === "",
							onPress: QueryConsoleMessage.RequestedRun({
								text: selected.trim() === "" ? text : selected,
							}),
						})
							.attr("title", "Ctrl or ⌘ Enter")
							.children("Run"),
			),
			Results(h, { results, error, isRunning }),
		);
	},
});

export const QueryConsole = QueryConsoleNoDeps.pipe(
	Component.provide([ListTables.layer, RunQuery.layer]),
);
