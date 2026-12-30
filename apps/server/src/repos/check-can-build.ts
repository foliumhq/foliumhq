import { CurrentUser } from "@foliumhq/api/auth";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { ServerConfig } from "../config";
import { users } from "../db/auth-tables";

export const checkCanBuild = Effect.fn("checkCanBuild")(function* () {
	const db = yield* Reader;
	const { id } = yield* CurrentUser;
	const { boatApiKey, buildEmails } = yield* Effect.orDie(ServerConfig);
	if (Option.isNone(boatApiKey)) {
		return yield* new Unavailable({
			message: "This Folium can’t build repos yet: BOAT_API_KEY is missing",
		});
	}

	const allowed = Option.getOrElse(buildEmails, () => "*").split(",");
	if (allowed.includes("*")) return;
	const [user] = yield* db.select().from(users).where(eq(users.id, id));
	if (user?.emailVerified && allowed.includes(user.email)) return;
	return yield* new Unavailable({
		message: "Your account can’t deploy repos on this Folium",
	});
});
