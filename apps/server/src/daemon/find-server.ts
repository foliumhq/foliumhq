import { Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import type { HttpServerRequest } from "effect/http";
import { servers } from "../db/deploy-tables";
import { hashToken } from "./hash-token";

export const getCredential = ({
	headers,
}: HttpServerRequest.HttpServerRequest) => {
	const { authorization = "" } = headers;
	return authorization.replace("Bearer ", "");
};

export const findServer = Effect.fn("findServer")(function* (
	credential: string,
) {
	const db = yield* Reader;
	const [server] = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(eq(servers.credentialHash, hashToken(credential)));
	return server;
});
