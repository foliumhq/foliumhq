import { isIPv4 } from "node:net";
import { QueryResult } from "@foliumhq/api/database";
import { DatabaseEngine } from "@foliumhq/api/project";
import { PortProtocol } from "@foliumhq/api/public-port";
import { VolumeFile } from "@foliumhq/api/volume";
import { Schema } from "effect";

const Address = Schema.String.check(
	Schema.makeFilter((address) => isIPv4(address)),
);

const Endpoint = Schema.String.check(
	Schema.makeFilter((endpoint) => {
		const [address = "", port = "", ...rest] = endpoint.split(":");
		const isPort = /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65_535;
		return isIPv4(address) && isPort && rest.length === 0;
	}),
);

const Answers = Schema.Record(Schema.String, Schema.NullOr(Endpoint));
export type Answers = typeof Answers.Type;

const MeshKey = Schema.String.check(
	Schema.isPattern(/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/),
);

export const NetworkCheck = Schema.Struct({
	token: Schema.String,
	hostname: Schema.String,
	vendor: Schema.optional(Schema.String),
	previousCredentialHash: Schema.optional(Schema.String),
	address: Schema.optional(Address),
	answers: Answers,
});
export type NetworkCheck = typeof NetworkCheck.Type;

export const NetworkVerdict = Schema.Struct({
	problem: Schema.NullOr(Schema.String),
});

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
	isVolumeFile: Schema.optional(Schema.Boolean),
	tunnelDomains: Schema.Array(Schema.String),
	publicDomains: Schema.Array(Schema.String),
	directDomains: Schema.Array(Schema.String),
	privateAddress: Schema.NullOr(Schema.String),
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

const Mesh = Schema.Struct({
	address: Schema.String,
	discovery: Schema.optional(Schema.Array(Schema.String)),
	peers: Schema.Array(
		Schema.Struct({
			publicKey: Schema.String,
			address: Schema.String,
			endpoint: Schema.NullOr(Schema.String),
			endpoints: Schema.optional(Schema.Array(Schema.String)),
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

export const Query = Schema.Struct({
	id: Schema.String,
	deploymentId: Schema.String,
	engine: DatabaseEngine,
	text: Schema.String,
});
export type Query = typeof Query.Type;

export const Desired = Schema.Struct({
	serverId: Schema.String,
	workloads: Schema.Array(Workload),
	tunnelToken: Schema.NullOr(Schema.String),
	mesh: Mesh,
	relay: Schema.optional(
		Schema.Struct({
			addresses: Schema.Array(Schema.String),
			publicKey: Schema.String,
			token: Schema.String,
			domains: Schema.Array(Schema.String),
			ports: Schema.Array(
				Schema.Struct({
					protocol: PortProtocol,
					port: Schema.Int,
					publicPort: Schema.Int,
					deploymentId: Schema.String,
				}),
			),
		}),
	),
	removedVolumes: Schema.optional(Schema.Array(Schema.String)),
	watchedLogs: Schema.optional(Schema.Array(Schema.String)),
	queries: Schema.optional(Schema.Array(Query)),
});

export const Report = Schema.Union([
	Schema.TaggedStruct("Load", { freePercent: Schema.Int }),
	Schema.TaggedStruct("Address", { address: Address }),
	Schema.TaggedStruct("ClosestRelay", { address: Address }),
	Schema.TaggedStruct("Mesh", {
		publicKey: MeshKey,
		localAddress: Address,
		answers: Schema.optional(Answers),
	}),
	Schema.TaggedStruct("Links", {
		connected: Schema.Array(MeshKey),
		failed: Schema.Array(MeshKey),
	}),
	Schema.TaggedStruct("PortsTaken", {}),
	Schema.TaggedStruct("VolumeRemoved", { serviceId: Schema.String }),
	Schema.TaggedStruct("Progress", {
		deploymentId: Schema.String,
		step: Schema.Literals(["pulling", "starting", "live"]),
		internalPort: Schema.optional(Schema.Int),
	}),
	Schema.TaggedStruct("Received", {
		deploymentId: Schema.String,
		megabytes: Schema.Int,
		totalMegabytes: Schema.Int,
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
	Schema.TaggedStruct("QueryDone", {
		queryId: Schema.String,
		results: Schema.Array(QueryResult),
	}),
	Schema.TaggedStruct("QueryFailed", {
		queryId: Schema.String,
		error: Schema.String,
	}),
]);
export type Report = typeof Report.Type;

export const FileRequest = Schema.Struct({
	id: Schema.String,
	serviceId: Schema.String,
	action: Schema.Union([
		Schema.TaggedStruct("List", { folders: Schema.Array(Schema.String) }),
		Schema.TaggedStruct("Read", { path: Schema.String }),
		Schema.TaggedStruct("Write", {
			path: Schema.String,
			content: Schema.Uint8ArrayFromBase64,
			isNew: Schema.Boolean,
		}),
		Schema.TaggedStruct("Delete", { path: Schema.String }),
	]),
});
export type FileRequest = typeof FileRequest.Type;

export const FileReply = Schema.Struct({
	id: Schema.String,
	result: Schema.Union([
		Schema.TaggedStruct("Listed", { files: Schema.Array(VolumeFile) }),
		Schema.TaggedStruct("Content", {
			content: Schema.Uint8ArrayFromBase64,
		}),
		Schema.TaggedStruct("Done", {}),
		Schema.TaggedStruct("Missing", {}),
		Schema.TaggedStruct("Failed", { error: Schema.String }),
	]),
});
export type FileReply = typeof FileReply.Type;
