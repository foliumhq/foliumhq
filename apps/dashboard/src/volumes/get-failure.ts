import { Cause, Option } from "effect";

type Failure = { readonly _tag: string; readonly message?: string };

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

export const getFailure = (error: Failure) =>
	error._tag === "Unavailable" && error.message !== undefined
		? error.message
		: UNREACHABLE;

export const getCauseFailure = (cause: Cause.Cause<Failure>) =>
	Option.match(Cause.findErrorOption(cause), {
		onNone: () => UNREACHABLE,
		onSome: getFailure,
	});
