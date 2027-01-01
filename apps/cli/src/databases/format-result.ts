import type { QueryResult } from "@foliumhq/api/database";
import { formatTable } from "../format-table";

const toCell = (cell: string | null) =>
	cell === null ? "null" : cell.replaceAll(/\r?\n/g, "↵");

export const formatResult = (result: QueryResult) => {
	if (result._tag === "Text") return result.text;
	const { columns, rows, rowCount } = result;
	const table = formatTable([columns, ...rows.map((row) => row.map(toCell))]);
	if (rows.length === 0) return `${table}\nNo rows`;
	return rowCount > rows.length
		? `${table}\nFirst ${rows.length} of ${rowCount} rows`
		: table;
};
