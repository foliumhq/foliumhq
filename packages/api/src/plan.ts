import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const PlanId = Schema.Literals(["free", "hobby", "pro"]);
export type PlanId = typeof PlanId.Type;

export const plans: Record<
	PlanId,
	{ name: string; dollarsPerMonth: number; serverLimit: number }
> = {
	free: { name: "Free", dollarsPerMonth: 0, serverLimit: 1 },
	hobby: { name: "Hobby", dollarsPerMonth: 5, serverLimit: 3 },
	pro: { name: "Pro", dollarsPerMonth: 20, serverLimit: 10 },
};

export const formatServers = (count: number) =>
	count === 1 ? "1 server" : `${count} servers`;

export const Plan = Schema.Struct({
	id: PlanId,
	serverLimit: Schema.Int,
	serverCount: Schema.Int,
	canChange: Schema.Boolean,
	next: Schema.NullOr(
		Schema.Struct({ id: PlanId, startsAt: Schema.DateTimeUtcFromMillis }),
	),
});
export type Plan = typeof Plan.Type;

export class PlansRpc extends RpcGroup.make(
	LiveRpc.query("Plan", {
		payload: { organizationId: Schema.String },
		success: Schema.NullOr(Plan),
		error: NotFound,
	}),
).middleware(Auth) {}

export class BillingRpc extends RpcGroup.make(
	Rpc.make("ChangePlan", {
		payload: { organizationId: Schema.String, plan: PlanId },
		success: Schema.Struct({ url: Schema.NullOr(Schema.String) }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("OpenBilling", {
		payload: { organizationId: Schema.String },
		success: Schema.Struct({ url: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
).middleware(Auth) {}
