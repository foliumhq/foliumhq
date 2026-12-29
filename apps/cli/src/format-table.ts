import { displayWidth } from "effect/cli/CliOutput";

export const formatTable = (rows: ReadonlyArray<ReadonlyArray<string>>) => {
	const widths = (rows[0] ?? []).map((_, column) =>
		Math.max(...rows.map((row) => displayWidth(row[column] ?? ""))),
	);
	return rows
		.map((row) =>
			row
				.map(
					(cell, column) =>
						cell + " ".repeat((widths[column] ?? 0) - displayWidth(cell)),
				)
				.join("  ")
				.trimEnd(),
		)
		.join("\n");
};
