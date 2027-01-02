import { Runtime, Schema } from "effect";

export class CliFailure extends Schema.TaggedError<
	CliFailure,
	{ readonly brand: unique symbol }
>()("CliFailure", {
	code: Schema.Literals([
		"bad_usage",
		"not_logged_in",
		"query_failed",
		"login_failed",
		"unreachable",
		"not_found",
		"unavailable",
		"deploy_failed",
		"not_connected",
		"no_server",
		"file_exists",
		"has_services",
		"unexpected",
	]),
	message: Schema.String,
	next: Schema.Array(Schema.String),
}) {
	override readonly [Runtime.errorReported] = false;
}
