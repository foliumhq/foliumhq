import type { QueryResult } from "@foliumhq/api/database";
import type { Html } from "effect/ui/html";

export type ResultsProps = {
	results: ReadonlyArray<QueryResult> | null;
	error: string | null;
	isRunning: boolean;
};

const count = new Intl.NumberFormat("en-US");

function Result<M>(h: Html.H<M>, result: QueryResult, index: number) {
	if (result._tag === "Text") {
		return h.pre.key(`${index}`).class("result-text").children(result.text);
	}
	const { columns, rows, rowCount } = result;
	return h.div.key(`${index}`).children(
		h.table.class("result-table").children(
			h.thead(
				h.tr(
					columns.map((column, position) =>
						h.th.key(`${position}`).attr("scope", "col").children(column),
					),
				),
			),
			h.tbody(
				rows.map((row, line) =>
					h.tr.key(`${line}`).children(
						row.map((cell, position) =>
							h.td
								.key(`${position}`)
								.class(cell === null && "result-null")
								.children(cell ?? "null"),
						),
					),
				),
			),
		),
		rows.length === 0 && h.p.class("result-note").children("No rows"),
		rowCount > rows.length &&
			h.p
				.class("result-note")
				.children(
					`First ${count.format(rows.length)} of ${count.format(rowCount)} rows`,
				),
	);
}

export function Results<M>(
	h: Html.H<M>,
	{ results, error, isRunning }: ResultsProps,
) {
	return h.div
		.class("results")
		.attrs({
			role: "region",
			"aria-label": "Results",
			"aria-busy": `${isRunning}`,
			tabindex: "0",
		})
		.children(
			error !== null &&
				h.p
					.class("result-text form-error")
					.attr("role", "alert")
					.children(error),
			error === null &&
				results?.map((result, index) => Result(h, result, index)),
		);
}
