export const getQueryError = (error: {
	readonly _tag: string;
	readonly message?: string;
}) =>
	["Unavailable", "QueryFailed"].includes(error._tag) &&
	error.message !== undefined
		? error.message
		: "Couldn’t reach Folium. Try again.";
