import { Schema } from "effect";

export class NotFound extends Schema.TaggedError<
	NotFound,
	{ readonly brand: unique symbol }
>()("NotFound", {
	entity: Schema.Literals([
		"organization",
		"member",
		"invite",
		"project",
		"service",
		"server",
		"deployment",
		"domain",
		"port",
		"import",
		"file",
	]),
	id: Schema.String,
}) {}
