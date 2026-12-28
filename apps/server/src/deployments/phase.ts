import { Clock, Effect } from "effect";
import type { StoredPhase } from "../db/deploy-tables";

export const pending: StoredPhase = {
	status: "pending",
	where: null,
	startedAt: null,
	finishedAt: null,
};

export const waiting: StoredPhase = { ...pending, status: "waiting" };

export const beginPhase = (where: string) =>
	Effect.map(Clock.currentTimeMillis, (startedAt): StoredPhase => ({
		status: "running",
		where,
		startedAt,
		finishedAt: null,
	}));

export const endPhase = (phase: StoredPhase, status: "done" | "failed") =>
	Effect.map(Clock.currentTimeMillis, (finishedAt): StoredPhase => ({
		...phase,
		status,
		startedAt: phase.startedAt ?? finishedAt,
		finishedAt,
	}));
