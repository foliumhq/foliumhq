import { Schema } from "effect";

export const Stage = Schema.Literals([
	"preview",
	"lifted",
	"opening",
	"open",
	"closing",
]);
export type Stage = typeof Stage.Type;
