import { Schema } from "effect";

export class NotFound extends Schema.TaggedError<
	NotFound,
	{ readonly brand: unique symbol }
>()("NotFound", {
	entity: Schema.Literals([
		"organization",
		"project",
		"service",
		"deployment",
		"domain",
		"import",
	]),
	id: Schema.String,
}) {}
