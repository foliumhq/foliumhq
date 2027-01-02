import * as Action from "@foliumhq/live/action";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { desc, eq } from "drizzle-orm";
import { Effect, Schema, Stream } from "effect";
import { deployments } from "../db/deploy-tables";
import { services, variableScans } from "../db/project-tables";
import { GitHub } from "../repos/github";
import { chooseSuggestions } from "./choose-suggestions";
import { isWorthReading, Mention, scanText } from "./scan-text";

const MAX_FILES = 20_000;

export const scanVariables = Action.make("ScanVariables", {
	payload: { serviceId: Schema.String, sha: Schema.String },
	success: Schema.NullOr(Schema.Array(Mention)),
});

const findUnscanned = Effect.fn("findUnscanned")(function* (
	serviceId: string,
	sha: string,
) {
	const db = yield* Reader;
	const [row] = yield* db
		.select()
		.from(services)
		.leftJoin(variableScans, eq(variableScans.serviceId, services.id))
		.where(eq(services.id, serviceId));
	return row?.variable_scans?.sha === sha ? undefined : row?.services;
});

export const ScanVariablesLive = scanVariables.toLayer({
	run: Effect.fn("ScanVariables")(function* ({ serviceId, sha }) {
		const live = yield* Live;
		const gitHub = yield* GitHub;
		const service = yield* live.read(findUnscanned(serviceId, sha));
		if (service?.source._tag !== "Repo") return null;
		const { repoId, userId, source } = service;
		const scans = yield* gitHub
			.readFiles({ repo: source.repo, repoId, userId, sha }, isWorthReading)
			.pipe(
				Stream.take(MAX_FILES),
				Stream.map(({ path, text }) => scanText(path, text, source.directory)),
				Stream.runCollect,
				Effect.timeout("2 minutes"),
			);
		return chooseSuggestions(scans, source.directory);
	}),
	onSuccess: Effect.fn("ScanVariables.onSuccess")(function* (
		{ serviceId, sha },
		found,
	) {
		if (found === null) return;
		const db = yield* Writer;
		const [latest] = yield* db
			.select()
			.from(deployments)
			.where(eq(deployments.serviceId, serviceId))
			.orderBy(desc(deployments.createdAt))
			.limit(1);
		if (latest?.commit?.sha !== sha) return;
		yield* db
			.insert(variableScans)
			.values({ serviceId, sha, found })
			.onConflictDoUpdate({
				target: variableScans.serviceId,
				set: { sha, found },
			});
	}),
	onFailure: () => Effect.void,
});
