import { Writer } from "@foliumhq/live/live";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { Answers } from "../daemon/protocol";
import { servers } from "../db/deploy-tables";
import { findEndpoint, findRouter } from "./find-router";

export const saveRouter = Effect.fn("saveRouter")(function* (
	serverId: string,
	answers: Answers,
) {
	const db = yield* Writer;
	const router = findRouter(answers);
	const isAnswered = Object.values(answers).some((answer) => answer !== null);
	const isKnown = isAnswered && router !== "unknown";
	yield* db
		.update(servers)
		.set({
			meshEndpoint: isAnswered ? findEndpoint(answers) : undefined,
			router: isKnown ? router : sql`coalesce(${servers.router}, 'unknown')`,
		})
		.where(eq(servers.id, serverId));
});
