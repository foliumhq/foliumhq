import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth, authMutation, authQuery } from "./auth";
import { NotFound } from "./not-found";

export const Phase = Schema.Struct({
	status: Schema.Literals(["pending", "waiting", "running", "done", "failed"]),
	where: Schema.NullOr(Schema.String),
	startedAt: Schema.NullOr(Schema.DateTimeUtcFromMillis),
	finishedAt: Schema.NullOr(Schema.DateTimeUtcFromMillis),
});
export type Phase = typeof Phase.Type;

export const Deployment = Schema.Struct({
	id: Schema.String,
	serviceId: Schema.String,
	commit: Schema.NullOr(
		Schema.Struct({
			sha: Schema.String,
			message: Schema.String,
			branch: Schema.String,
		}),
	),
	status: Schema.Literals(["running", "live", "failed", "cancelled"]),
	build: Phase,
	deploy: Phase,
	start: Phase,
	error: Schema.NullOr(Schema.String),
	createdAt: Schema.DateTimeUtcFromMillis,
});
export type Deployment = typeof Deployment.Type;

export const LogLine = Schema.Struct({
	line: Schema.Int,
	phase: Schema.Literals(["build", "deploy", "start"]),
	at: Schema.DateTimeUtcFromMillis,
	text: Schema.String,
});
export type LogLine = typeof LogLine.Type;

export class DeploymentsRpc extends RpcGroup.make(
	authQuery("Deployments", {
		payload: { projectId: Schema.String },
		success: Schema.Array(Deployment),
		error: NotFound,
	}),
	authMutation("Redeploy", {
		payload: { serviceId: Schema.String },
		success: Schema.Void,
		error: NotFound,
	}),
	authMutation("CancelDeployment", {
		payload: { deploymentId: Schema.String },
		success: Schema.Void,
		error: NotFound,
	}),
) {}

export class DeploymentLogsRpc extends RpcGroup.make(
	Rpc.make("DeploymentLogs", {
		payload: { deploymentId: Schema.String },
		success: LogLine,
		error: NotFound,
		stream: true,
	}).middleware(Auth),
) {}
