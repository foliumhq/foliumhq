import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Effect, Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { Deployment } from "./deployment";
import { Domain } from "./domain";
import { DatabaseHost, Hosting } from "./hosting";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const CanvasPosition = Schema.Struct({
	column: Schema.Finite,
	row: Schema.Finite,
});
export type CanvasPosition = typeof CanvasPosition.Type;

export const DatabaseEngine = Schema.Literals(["postgres", "redis"]);
export type DatabaseEngine = typeof DatabaseEngine.Type;

export const ServiceSource = Schema.Union([
	Schema.TaggedStruct("Repo", {
		repo: Schema.String,
		branch: Schema.String,
		directory: Schema.String,
		summary: Schema.String,
	}),
	Schema.TaggedStruct("Image", { image: Schema.String }),
	Schema.TaggedStruct("Database", {
		engine: DatabaseEngine,
		version: Schema.String,
	}),
]);
export type ServiceSource = typeof ServiceSource.Type;

export const ServiceKind = Schema.Literals([
	"site",
	"api",
	"worker",
	"database",
	"job",
]);
export type ServiceKind = typeof ServiceKind.Type;

export const Placement = Schema.Struct({
	isAutomatic: Schema.Boolean,
	serverIds: Schema.Array(Schema.String),
});
export type Placement = typeof Placement.Type;

export const ServiceSettings = Schema.Struct({
	startCommand: Schema.NullOr(Schema.String),
	healthPath: Schema.NullOr(Schema.String),
});
export type ServiceSettings = typeof ServiceSettings.Type;

export const Variable = Schema.Struct({
	name: Schema.String,
	value: Schema.String,
});
export type Variable = typeof Variable.Type;

export const Service = Schema.Struct({
	id: Schema.String,
	importId: Schema.NullOr(Schema.String),
	name: Schema.String,
	kind: ServiceKind,
	source: ServiceSource,
	port: Schema.NullOr(Schema.Int),
	position: CanvasPosition,
	placement: Placement,
	settings: ServiceSettings.pipe(
		Schema.withDecodingDefaultKey(
			Effect.succeed({ startCommand: null, healthPath: null }),
		),
	),
	deploysOnPush: Schema.Boolean.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
	domains: Schema.Array(Domain),
	internalAddress: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	hosting: Schema.NullOr(Hosting).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	deployment: Schema.NullOr(Deployment),
	restartsToMove: Schema.Boolean.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
	isServing: Schema.Boolean.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
	isServerOffline: Schema.Boolean.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
	previewUrl: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
});
export type Service = typeof Service.Type;

export const ProjectStatus = Schema.Literals([
	"idle",
	"deploying",
	"live",
	"failed",
]);
export type ProjectStatus = typeof ProjectStatus.Type;

export const Project = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	organizationId: Schema.String,
	services: Schema.Array(Service),
	connections: Schema.Array(
		Schema.Struct({ from: Schema.String, to: Schema.String }),
	),
	imports: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			repo: Schema.String,
			status: Schema.Literals(["reading", "failed"]),
			error: Schema.NullOr(Schema.String),
		}),
	),
});
export type Project = typeof Project.Type;

export const Reference = Schema.Struct({
	service: Schema.String,
	variable: Schema.String,
	reference: Schema.String,
});
export type Reference = typeof Reference.Type;

export const DeletedService = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	kind: ServiceKind,
	host: Schema.NullOr(DatabaseHost).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	purgeAt: Schema.DateTimeUtcFromMillis,
});
export type DeletedService = typeof DeletedService.Type;

export const ProjectSummary = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	status: ProjectStatus,
	detail: Schema.String,
	services: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			kind: ServiceKind,
			position: CanvasPosition,
			status: ProjectStatus,
		}),
	),
	connections: Project.fields.connections,
});
export type ProjectSummary = typeof ProjectSummary.Type;

export const ProjectName = Schema.Trimmed.check(
	Schema.isNonEmpty(),
	Schema.isMaxLength(60),
);

export const ProjectStart = Schema.Union([
	Schema.TaggedStruct("Repo", { repo: Schema.String }),
	Schema.TaggedStruct("Database", { engine: DatabaseEngine }),
	Schema.TaggedStruct("Empty", { name: ProjectName }),
]);
export type ProjectStart = typeof ProjectStart.Type;

export const HostOffer = Schema.Struct({
	host: DatabaseHost,
	engine: DatabaseEngine,
	pricePerMonth: Schema.Finite,
});
export type HostOffer = typeof HostOffer.Type;

const Changed = Schema.Struct({ hasChanged: Schema.Boolean });

const VariablesChanged = Schema.Struct({
	hasChanged: Schema.Boolean,
	redeployedIds: Schema.Array(Schema.String),
});

export class ProjectsRpc extends RpcGroup.make(
	LiveRpc.query("Project", {
		payload: { projectId: Schema.String },
		success: Project,
		error: NotFound,
	}),
	LiveRpc.query("Projects", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(ProjectSummary),
		error: NotFound,
	}),
	Rpc.make("CreateProject", {
		payload: { organizationId: Schema.String, start: ProjectStart },
		success: Schema.Struct({ projectId: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("RenameProject", {
		payload: { projectId: Schema.String, name: ProjectName },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("DeleteProject", {
		payload: { projectId: Schema.String },
		error: NotFound,
	}),
	Rpc.make("DeployRepo", {
		payload: { projectId: Schema.String, repo: Schema.String },
		success: Schema.Struct({ importId: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("RemoveImport", {
		payload: { importId: Schema.String },
		error: NotFound,
	}),
	Rpc.make("AddDatabase", {
		payload: { projectId: Schema.String, engine: DatabaseEngine },
		success: Schema.Struct({ serviceId: Schema.String }),
		error: NotFound,
	}),
	Rpc.make("AddImage", {
		payload: { projectId: Schema.String, image: Schema.String },
		success: Schema.Struct({ serviceId: Schema.String }),
		error: NotFound,
	}),
	Rpc.make("SetPlacement", {
		payload: { serviceId: Schema.String, placement: Placement },
		success: Changed,
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("SetSettings", {
		payload: {
			serviceId: Schema.String,
			settings: ServiceSettings,
			branch: Schema.optional(Schema.String),
		},
		success: Changed,
		error: Schema.Union([NotFound, Unavailable]),
	}),
	LiveRpc.query("Variables", {
		payload: { serviceId: Schema.String },
		success: Schema.String,
		error: NotFound,
	}),
	LiveRpc.query("VariableList", {
		payload: { serviceId: Schema.String },
		success: Schema.Array(Variable),
		error: NotFound,
	}),
	Rpc.make("SetVariables", {
		payload: { serviceId: Schema.String, variables: Schema.String },
		success: VariablesChanged,
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("EditVariables", {
		payload: {
			serviceId: Schema.String,
			set: Schema.Record(Schema.String, Schema.String),
			remove: Schema.Array(Schema.String),
		},
		success: VariablesChanged,
		error: Schema.Union([NotFound, Unavailable]),
	}),
	LiveRpc.query("References", {
		payload: { serviceId: Schema.String },
		success: Schema.Array(Reference),
		error: NotFound,
	}),
	Rpc.make("ConnectDatabase", {
		payload: { serviceId: Schema.String, databaseId: Schema.String },
		success: VariablesChanged,
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("HostOffers", { success: Schema.Array(HostOffer) }),
	Rpc.make("MoveDatabase", {
		payload: { serviceId: Schema.String, host: DatabaseHost },
		success: Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("CancelMove", {
		payload: { serviceId: Schema.String },
		error: NotFound,
	}),
	Rpc.make("MoveService", {
		payload: { serviceId: Schema.String, position: CanvasPosition },
		error: NotFound,
	}),
	LiveRpc.query("DeletedServices", {
		payload: { projectId: Schema.String },
		success: Schema.Array(DeletedService),
		error: NotFound,
	}),
	Rpc.make("DeleteService", {
		payload: { serviceId: Schema.String },
		error: NotFound,
	}),
	Rpc.make("RestoreService", {
		payload: { serviceId: Schema.String },
		success: Schema.Struct({ name: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("PurgeService", {
		payload: { serviceId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
).middleware(Auth) {}
