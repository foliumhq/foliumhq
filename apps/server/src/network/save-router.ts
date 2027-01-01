import { Writer } from "@foliumhq/live/live";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { Answers } from "../daemon/protocol";
import { servers } from "../db/deploy-tables";
import { findEndpoint, findRouter, type Router } from "./find-router";

export const keepKnown = (router: Router) =>
	router === "unknown" ? sql`coalesce(${servers.router}, 'unknown')` : router;

export const saveRouter = Effect.fn("saveRouter")(function* (
	serverId: string,
	answers: Answers,
) {
	const db = yield* Writer;
	const isAnswered = Object.values(answers).some((answer) => answer !== null);
	yield* db
		.update(servers)
		.set({
			meshEndpoint: isAnswered ? findEndpoint(answers) : undefined,
			router: keepKnown(isAnswered ? findRouter(answers) : "unknown"),
		})
		.where(eq(servers.id, serverId));
});
