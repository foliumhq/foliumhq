import { Live, Writer } from "@foliumhq/live/live";
import { eq, lte, sql } from "drizzle-orm";
import { Effect } from "effect";
import { buildMachines } from "../db/deploy-tables";
import { repeatEvery } from "../repeat-every";
import { Builder } from "./builder";

export const claimMachine = Effect.fn("claimMachine")(function* (
	serviceId: string,
) {
	const db = yield* Writer;
	const [claimed] = yield* db
		.delete(buildMachines)
		.where(eq(buildMachines.serviceId, serviceId))
		.returning();
	return claimed?.sandboxId;
});

const claimIdle = Effect.fn("claimIdle")(function* (idleFor: string) {
	const db = yield* Writer;
	return yield* db
		.delete(buildMachines)
		.where(lte(buildMachines.idleSince, sql`now() - ${idleFor}::interval`))
		.returning();
});

export const deleteIdleMachines = Effect.fn("deleteIdleMachines")(function* (
	idleFor: string,
) {
	const live = yield* Live;
	const builder = yield* Builder;
	const idle = yield* live.mutation(claimIdle(idleFor));
	yield* Effect.forEach(idle, ({ sandboxId }) =>
		builder.deleteMachine(sandboxId),
	);
});

export const IdleMachines = repeatEvery(
	"1 minute",
	"IdleMachines",
	deleteIdleMachines("10 minutes"),
);
