import * as Action from "@foliumhq/live/action";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { desc, eq } from "drizzle-orm";
import { Effect, Option, Schema, Stream } from "effect";
import { Digest } from "effect/crypto";
import { deployments } from "../db/deploy-tables";
import { services, variableScans } from "../db/project-tables";
import { GitHub } from "../repos/github";
import { type Answer, applyAnswer } from "./apply-answer";
import { chooseSuggestions } from "./choose-suggestions";
import { getExcerpt, joinExcerpts } from "./get-excerpt";
import { pickRequired } from "./pick-required";
import { isWorthReading, scanText } from "./scan-text";

const MAX_FILES = 20_000;

export const scanVariables = Action.make("ScanVariables", {
	payload: { serviceId: Schema.String, sha: Schema.String },
});

const findScanned = Effect.fn("findScanned")(function* (serviceId: string) {
	const db = yield* Reader;
	const [row] = yield* db
		.select({ service: services, scan: variableScans })
		.from(services)
		.leftJoin(variableScans, eq(variableScans.serviceId, services.id))
		.where(eq(services.id, serviceId));
	return row;
});

const findAnswer = Effect.fn("findAnswer")(function* (
	excerpts: string,
	last: Answer | null,
) {
	if (excerpts === "") return null;
	const digest = yield* Digest.Digest;
	const question = yield* digest.digestHex(
		Digest.sha256,
		new TextEncoder().encode(excerpts),
	);
	if (last?.question === question) return last;
	const picked = yield* pickRequired(excerpts);
	return Option.match(picked, {
		onNone: () => last,
		onSome: (picked) => ({ question, ...picked }),
	});
}, Effect.provide(Digest.layerWebCrypto));

const saveScan = Effect.fn("saveScan")(function* (
	scan: typeof variableScans.$inferInsert,
) {
	const db = yield* Writer;
	const [latest] = yield* db
		.select()
		.from(deployments)
		.where(eq(deployments.serviceId, scan.serviceId))
		.orderBy(desc(deployments.createdAt))
		.limit(1);
	if (latest?.commit?.sha !== scan.sha) return;
	yield* db
		.insert(variableScans)
		.values(scan)
		.onConflictDoUpdate({ target: variableScans.serviceId, set: scan });
});

export const ScanVariablesLive = scanVariables.toLayer({
	run: Effect.fn("ScanVariables")(function* ({ serviceId, sha }) {
		const live = yield* Live;
		const gitHub = yield* GitHub;
		const row = yield* live.read(findScanned(serviceId));
		if (row === undefined) return;
		if (row.scan?.sha === sha && row.scan.isFinished) return;
		const { repoId, userId, source } = row.service;
		if (source._tag !== "Repo") return;
		const { directory } = source;
		const files = yield* gitHub
			.readFiles({ repo: source.repo, repoId, userId, sha }, isWorthReading)
			.pipe(
				Stream.take(MAX_FILES),
				Stream.map(({ path, text }) => {
					const scan = scanText(path, text, directory);
					return { scan, excerpt: getExcerpt(path, text, scan, directory) };
				}),
				Stream.runCollect,
				Effect.timeout("2 minutes"),
			);
		const scans = files.map(({ scan }) => scan);
		const suggestions = chooseSuggestions(scans, directory);
		const save = (answer: Answer | null, isFinished: boolean) =>
			live.mutation(
				saveScan({
					serviceId,
					sha,
					answer,
					isFinished,
					...applyAnswer(scans, suggestions, answer),
				}),
			);

		const last = row.scan?.answer ?? null;
		yield* save(last, false);
		const excerpts = joinExcerpts(
			files.flatMap(({ excerpt }) => excerpt ?? []),
		);
		yield* save(yield* findAnswer(excerpts, last), true);
	}),
	onFailure: () => Effect.void,
});
