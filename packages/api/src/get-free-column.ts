export const getFreeColumn = (columns: ReadonlyArray<number>) =>
	Math.max(-1, ...columns) + 1;
