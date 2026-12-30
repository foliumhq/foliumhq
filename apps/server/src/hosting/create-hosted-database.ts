import * as Action from "@foliumhq/live/action";
import { Writer } from "@foliumhq/live/live";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { deployments } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { redeployCurrent } from "../deployments/redeploy-current";
import { getAccessToken } from "./host-accounts";
import { PlanetScale } from "./planet-scale";

const Created = Schema.Struct({
	url: Schema.String,
	connectionUrl: Schema.String,
});

export const createHostedDatabase = Action.make("CreateHostedDatabase", {
	payload: {
		moveId: Schema.String,
		organizationId: Schema.String,
		database: Schema.String,
		knownUrl: Schema.NullOr(Schema.String),
	},
	success: Created,
});

const updateCreating = Effect.fn("updateCreating")(function* (
	moveId: string,
	values: Partial<typeof hostings.$inferInsert>,
) {
	const db = yield* Writer;
	return yield* db
		.update(hostings)
		.set({ ...values, updatedAt: sql`now()` })
		.where(and(eq(hostings.moveId, moveId), eq(hostings.status, "creating")))
		.returning();
});

const findDeployment = Effect.fn("findDeployment")(function* (
	serviceId: string,
	status: "live" | "running",
) {
	const db = yield* Writer;
	const [deployment] = yield* db
		.select()
		.from(deployments)
		.where(
			and(eq(deployments.serviceId, serviceId), eq(deployments.status, status)),
		);
	return deployment;
});

const startCopy = Effect.fn("startCopy")(function* ({
	serviceId,
	gatewayDeploymentId,
}: typeof hostings.$inferSelect) {
	const db = yield* Writer;
	const update = (values: Partial<typeof hostings.$inferInsert>) =>
		db.update(hostings).set(values).where(eq(hostings.serviceId, serviceId));

	const live = yield* findDeployment(serviceId, "live");
	if (live !== undefined && live.id === gatewayDeploymentId) {
		return yield* update({ status: "copying" });
	}
	const canCopy = live !== undefined && live.hasChangeLog;
	if (!canCopy) yield* redeployCurrent(serviceId);
	const started = canCopy ? live : yield* findDeployment(serviceId, "running");
	yield* update({
		status: "copying",
		gatewayDeploymentId: started?.id ?? null,
		gatewayPassword: SecureRandom.randomHexUnsafe(16),
	});
});

export const CreateHostedDatabaseLive = createHostedDatabase.toLayer({
	run: Effect.fn("CreateHostedDatabase")(function* ({
		organizationId,
		database,
		knownUrl,
	}) {
		const planetScale = yield* PlanetScale;
		const token = yield* getAccessToken(organizationId);
		const organization = yield* planetScale.findOrganization(token);
		const place = { token, organization, database };
		const { url, branch } = yield* planetScale.openDatabase(place);
		if (knownUrl !== null) return { url, connectionUrl: knownUrl };
		const connectionUrl = yield* Action.step("CreatePassword", {
			success: Schema.String,
			run: planetScale.createPassword(place, branch),
		});
		return { url, connectionUrl };
	}),
	onSuccess: Effect.fn("CreateHostedDatabase.onSuccess")(function* (
		{ moveId },
		created,
	) {
		for (const hosting of yield* updateCreating(moveId, created)) {
			yield* startCopy(hosting);
		}
	}),
	onFailure: ({ moveId }, { message }) =>
		updateCreating(moveId, { status: "failed", error: message }),
});
