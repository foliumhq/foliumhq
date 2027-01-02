export const getFailure = (error: {
	readonly _tag: string;
	readonly message?: string;
}) =>
	error._tag === "Unavailable" && error.message !== undefined
		? error.message
		: "Couldn’t reach Folium. Try again.";
