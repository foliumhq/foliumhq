import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, asc, desc, eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { ServerConfig } from "../config";
import { deployments } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { previews } from "../db/preview-tables";
import { Cloudflare } from "../domains/cloudflare";
import { repeatEvery } from "../repeat-every";

const findOutdated = Effect.fn("findOutdated")(function* () {
	const db = yield* Reader;
	const tenSecondsAgo = (yield* Clock.currentTimeMillis) - 10_000;
	const sites = yield* db
		.selectDistinctOn([deployments.serviceId], {
			serviceId: deployments.serviceId,
			deploymentId: deployments.id,
			start: deployments.start,
			domain: domains.name,
			previewedId: previews.deploymentId,
		})
		.from(deployments)
		.innerJoin(
			domains,
			and(
				eq(domains.serviceId, deployments.serviceId),
				eq(domains.status, "live"),
			),
		)
		.leftJoin(previews, eq(previews.serviceId, deployments.serviceId))
		.where(eq(deployments.status, "live"))
		.orderBy(
			deployments.serviceId,
			desc(deployments.createdAt),
			asc(domains.isFolium),
		);
	return sites.find(({ deploymentId, previewedId, start }) => {
		const hasReplacedOldVersion =
			start.finishedAt !== null && start.finishedAt < tenSecondsAgo;
		return hasReplacedOldVersion && deploymentId !== previewedId;
	});
});

type Outdated = NonNullable<Effect.Success<ReturnType<typeof findOutdated>>>;

const savePreview = Effect.fn("savePreview")(function* (
	preview: typeof previews.$inferInsert,
) {
	const db = yield* Writer;
	yield* db
		.insert(previews)
		.values(preview)
		.onConflictDoUpdate({ target: previews.serviceId, set: preview });
});

const isPage = Effect.fn("isPage")(function* (url: string) {
	const http = yield* HttpClient.HttpClient;
	return yield* http.get(url).pipe(
		Effect.flatMap(HttpClientResponse.filterStatus((status) => status < 400)),
		Effect.map(({ status, headers: { "content-type": type = "" } }) => {
			const isRedirect = status >= 300;
			return isRedirect || type.startsWith("text/html");
		}),
		Effect.scoped,
		Effect.timeout("10 seconds"),
		Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
	);
});

const takePreview = Effect.fn("takePreview")(function* ({
	serviceId,
	deploymentId,
	domain,
}: Outdated) {
	const live = yield* Live;
	const cloudflare = yield* Cloudflare;
	const url = `https://${domain}`;
	yield* Effect.gen(function* () {
		const image = (yield* isPage(url))
			? yield* cloudflare.takeScreenshot(url)
			: null;
		yield* live.mutation(savePreview({ serviceId, deploymentId, image }));
	}).pipe(
		Effect.catch((error) =>
			Effect.logWarning(`No preview of ${domain}`, error).pipe(
				Effect.andThen(live.mutation(savePreview({ serviceId, deploymentId }))),
			),
		),
	);
});

export const takeNextPreview = Effect.fn("takeNextPreview")(function* () {
	const live = yield* Live;
	const { apps } = yield* ServerConfig;
	if (Option.isNone(apps)) return;
	const outdated = yield* live.read(findOutdated());
	if (outdated !== undefined) yield* takePreview(outdated);
});

export const Previews = repeatEvery(
	"10 seconds",
	"Previews",
	takeNextPreview(),
);
