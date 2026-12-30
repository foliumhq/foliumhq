import { isIPv4 } from "node:net";
import { Schema } from "effect";

const Address = Schema.String.check(
	Schema.makeFilter((address) => isIPv4(address)),
);

export const Workload = Schema.Struct({
	deploymentId: Schema.String,
	serviceId: Schema.String,
	projectId: Schema.String,
	name: Schema.String,
	internalName: Schema.optional(Schema.String),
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
	privateAddress: Schema.NullOr(Schema.String),
	gateway: Schema.optional(
		Schema.Struct({
			image: Schema.String,
			command: Schema.Array(Schema.String),
			environment: Schema.Record(Schema.String, Schema.String),
			redirectImage: Schema.String,
			redirectCommand: Schema.Array(Schema.String),
		}),
	),
});
export type Workload = typeof Workload.Type;

export const Job = Schema.Struct({
	id: Schema.String,
	deploymentId: Schema.String,
	isCancelled: Schema.Boolean,
	neverFails: Schema.Boolean,
	image: Schema.String,
	command: Schema.Array(Schema.String),
	environment: Schema.Record(Schema.String, Schema.String),
});
export type Job = typeof Job.Type;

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

const Mesh = Schema.Struct({
	address: Schema.String,
	peers: Schema.Array(
		Schema.Struct({
			publicKey: Schema.String,
			address: Schema.String,
			endpoint: Schema.NullOr(Schema.String),
		}),
	),
	networks: Schema.Array(
		Schema.Struct({
			projectId: Schema.String,
			number: Schema.Int,
			subnet: Schema.String,
			peers: Schema.Array(Schema.String),
			hosts: Schema.Record(Schema.String, Schema.String),
			proxyAddress: Schema.optional(Schema.String),
		}),
	),
	domains: Schema.optional(
		Schema.Array(
			Schema.Struct({
				projectId: Schema.String,
				name: Schema.String,
				proxyAddress: Schema.optional(Schema.String),
			}),
		),
	),
});

export const Desired = Schema.Struct({
	serverId: Schema.String,
	workloads: Schema.Array(Workload),
	tunnelToken: Schema.NullOr(Schema.String),
	mesh: Mesh,
	removedVolumes: Schema.optional(Schema.Array(Schema.String)),
	jobs: Schema.optional(Schema.Array(Job)),
	watchedLogs: Schema.optional(Schema.Array(Schema.String)),
});

export const Report = Schema.Union([
	Schema.TaggedStruct("Load", {
		freePercent: Schema.Int,
		version: Schema.optional(Schema.Int),
	}),
	Schema.TaggedStruct("Address", { address: Address }),
	Schema.TaggedStruct("Mesh", {
		publicKey: Schema.String.check(
			Schema.isPattern(/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/),
		),
		localAddress: Address,
	}),
	Schema.TaggedStruct("PortsTaken", {}),
	Schema.TaggedStruct("VolumeRemoved", { serviceId: Schema.String }),
	Schema.TaggedStruct("JobDone", { jobId: Schema.String }),
	Schema.TaggedStruct("JobFailed", {
		jobId: Schema.String,
		error: Schema.String,
	}),
	Schema.TaggedStruct("Progress", {
		deploymentId: Schema.String,
		step: Schema.Literals(["pulling", "starting", "live"]),
		internalPort: Schema.optional(Schema.Int),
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
