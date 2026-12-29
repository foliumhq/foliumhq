import { Schema } from "effect";

export class Unavailable extends Schema.TaggedError<
	Unavailable,
	{ readonly brand: unique symbol }
>()("Unavailable", { message: Schema.String }) {}
