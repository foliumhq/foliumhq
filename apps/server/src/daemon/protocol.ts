import { Schema } from "effect";

export const Workload = Schema.Struct({
	deploymentId: Schema.String,
	serviceId: Schema.String,
	projectId: Schema.String,
	name: Schema.String,
	image: Schema.String,
	downloadPath: Schema.NullOr(Schema.String),
	port: Schema.NullOr(Schema.Int),
	isLive: Schema.Boolean,
	command: Schema.optional(Schema.Array(Schema.String)),
	startCommand: Schema.optional(Schema.String),
	healthCheck: Schema.optional(
		Schema.Struct({
			path: Schema.String,
			host: Schema.String,
			mustSucceed: Schema.Boolean,
			mustAnswer: Schema.Boolean,
		}),
	),
	environment: Schema.Record(Schema.String, Schema.String),
	volumePath: Schema.NullOr(Schema.String),
	tunnelDomains: Schema.Array(Schema.String),
	publicDomains: Schema.Array(Schema.String),
});
export type Workload = typeof Workload.Type;

export const Registration = Schema.Struct({
	token: Schema.String,
	credential: Schema.String,
	hostname: Schema.String,
	vendor: Schema.optional(Schema.String),
	cpus: Schema.Int,
	memoryMegabytes: Schema.Int,
	previousCredentialHash: Schema.optional(Schema.String),
});
export type Registration = typeof Registration.Type;

export const Desired = Schema.Struct({
	serverId: Schema.String,
	workloads: Schema.Array(Workload),
	tunnelToken: Schema.NullOr(Schema.String),
	removedVolumes: Schema.optional(Schema.Array(Schema.String)),
	watchedLogs: Schema.optional(Schema.Array(Schema.String)),
});

export const Report = Schema.Union([
	Schema.TaggedStruct("Load", { freePercent: Schema.Int }),
	Schema.TaggedStruct("Address", { address: Schema.String }),
	Schema.TaggedStruct("PortsTaken", {}),
	Schema.TaggedStruct("VolumeRemoved", { serviceId: Schema.String }),
	Schema.TaggedStruct("Progress", {
		deploymentId: Schema.String,
		step: Schema.Literals(["pulling", "starting", "live"]),
	}),
	Schema.TaggedStruct("Failed", {
		deploymentId: Schema.String,
		error: Schema.String,
	}),
	Schema.TaggedStruct("Log", {
		deploymentId: Schema.String,
		phase: Schema.Literals(["deploy", "start"]),
		text: Schema.String,
	}),
	Schema.TaggedStruct("AppLogs", {
		deploymentId: Schema.String,
		lines: Schema.Array(
			Schema.Struct({ at: Schema.String, text: Schema.String }),
		),
	}),
]);
export type Report = typeof Report.Type;
