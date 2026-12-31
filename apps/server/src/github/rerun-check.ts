import { Reader } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	eq,
	gt,
	isNotNull,
	isNull,
	ne,
	notExists,
	type SQL,
	sql,
} from "drizzle-orm";
import { Effect, Schema } from "effect";
import { deployments } from "../db/deploy-tables";
import { gitHubChecks } from "../db/github-tables";
import { services } from "../db/project-tables";
import { startDeployment } from "../deployments/start-deployment";

const newer = aliasedTable(deployments, "newer");

export const CheckRun = Schema.Struct({
	action: Schema.String,
	check_run: Schema.Struct({ id: Schema.Int }),
});

export const CheckSuite = Schema.Struct({
	action: Schema.String,
	check_suite: Schema.Struct({ head_sha: Schema.String }),
	repository: Schema.Struct({ id: Schema.Int }),
});

const rerunWhere = Effect.fn("rerunWhere")(function* (
	condition: SQL | undefined,
) {
	const db = yield* Reader;
	const replacements = db
		.select()
		.from(newer)
		.where(
			and(
				eq(newer.serviceId, deployments.serviceId),
				gt(newer.createdAt, deployments.createdAt),
			),
		);
	const latest = yield* db
		.select({ serviceId: deployments.serviceId, commit: deployments.commit })
		.from(gitHubChecks)
		.innerJoin(deployments, eq(deployments.id, gitHubChecks.deploymentId))
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.where(
			and(
				isNotNull(gitHubChecks.checkId),
				condition,
				ne(deployments.status, "running"),
				isNull(services.purgeAt),
				notExists(replacements),
			),
		);
	for (const { serviceId, commit } of latest) {
		yield* startDeployment(serviceId, commit);
	}
});

export const rerunCheck = Effect.fn("rerunCheck")(function* ({
	action,
	check_run: { id },
}: typeof CheckRun.Type) {
	if (action !== "rerequested") return;
	yield* rerunWhere(eq(gitHubChecks.checkId, id));
});

export const rerunSuite = Effect.fn("rerunSuite")(function* ({
	action,
	check_suite: { head_sha: sha },
	repository,
}: typeof CheckSuite.Type) {
	if (action !== "rerequested") return;
	yield* rerunWhere(
		and(
			eq(services.repoId, repository.id),
			sql`${deployments.commit}->>'sha' = ${sha}`,
		),
	);
});
