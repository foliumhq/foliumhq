import type { Unauthorized } from "@foliumhq/api/auth";
import type { QueryFailed } from "@foliumhq/api/database";
import type { DomainTaken } from "@foliumhq/api/domain";
import type { NotFound } from "@foliumhq/api/not-found";
import type { ReposUnavailable } from "@foliumhq/api/repo";
import type { Unavailable } from "@foliumhq/api/unavailable";
import type { Config, PlatformError, Schema } from "effect";
import type { CliError } from "effect/cli";
import type { HttpClientError } from "effect/http";
import type { RpcClientError } from "effect/rpc";
import { CliFailure } from "./cli-failure";

type FoliumError =
	| CliError.CliError
	| CliFailure
	| Unauthorized
	| DomainTaken
	| NotFound
	| QueryFailed
	| ReposUnavailable
	| Unavailable
	| Config.ConfigError
	| PlatformError.PlatformError
	| Schema.SchemaError
	| HttpClientError.HttpClientError
	| RpcClientError.RpcClientError;

export const toFailure = (error: FoliumError) => {
	switch (error._tag) {
		case "CliFailure":
			return error;
		case "Unauthorized":
			return new CliFailure({
				code: "not_logged_in",
				message: "Your login has expired",
				next: ["folium login"],
			});
		case "NotFound":
			return new CliFailure({
				code: "not_found",
				message: `There is no ${error.entity} with the id ${error.id}`,
				next: ["folium list"],
			});
		case "DomainTaken":
			return new CliFailure({
				code: "unavailable",
				message: `${error.domain} is already on another service`,
				next: ["folium domains list"],
			});
		case "Unavailable":
		case "ReposUnavailable":
			return new CliFailure({
				code: "unavailable",
				message: error.message,
				next: [],
			});
		case "QueryFailed":
			return new CliFailure({
				code: "query_failed",
				message: error.message,
				next: [],
			});
		case "HttpClientError":
		case "RpcClientError":
			return new CliFailure({
				code: "unreachable",
				message: `Couldn’t reach Folium: ${error.message}`,
				next: [],
			});
		default:
			return new CliFailure({
				code: "unexpected",
				message: error.message,
				next: [],
			});
	}
};
