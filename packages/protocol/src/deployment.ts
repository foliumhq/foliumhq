import { Schema } from "effect";

const bounds = { minimum: 1, maximum: 65535 };
const Port = Schema.Int.check(Schema.isBetween(bounds)).annotate({
	toJsonSchema: () => ({ ...bounds, format: "uint16" }),
});
const Revision = Schema.String.check(Schema.isUUID(4));

export const Application = Schema.Struct({
	image: Schema.String.check(
		Schema.isPattern(/^[a-z0-9][a-zA-Z0-9._:/@-]{0,254}$/u),
	),
	port: Port,
});

export const Deployment = Schema.Struct({
	serviceId: Revision,
	revision: Revision,
	...Application.fields,
});
export type Deployment = typeof Deployment.Type;

export const Report = Schema.Struct({
	revision: Revision,
	status: Schema.Literals(["starting", "live", "failed"]),
	active: Schema.NullOr(Schema.Struct({ revision: Revision, port: Port })),
});
export type Report = typeof Report.Type;

export const Position = Schema.Struct({ x: Schema.Finite, y: Schema.Finite });

const Staged = Schema.Struct({
	...Application.fields,
	serverId: Schema.NullOr(Revision),
});
const Desired = Schema.Struct({ ...Deployment.fields, serverId: Revision });

export const Service = Schema.Struct({
	id: Revision,
	name: Schema.String,
	position: Schema.NullOr(Position),
	version: Revision,
	staged: Schema.NullOr(Staged),
	desired: Schema.NullOr(Desired),
	activeServerId: Schema.NullOr(Revision),
	actual: Schema.NullOr(Report),
});
export type Service = typeof Service.Type;

export const Environment = Schema.Array(Service);
export type Environment = typeof Environment.Type;

const Name = Schema.String.check(Schema.isPattern(/^\S(?:.{0,62}\S)?$/u));
export const Project = Schema.Struct({
	id: Revision,
	name: Name,
	serverCount: Schema.Int,
	serviceCount: Schema.Int,
});
export type Project = typeof Project.Type;
export const Server = Schema.Struct({ id: Revision, name: Name });
export const WorkspaceSnapshot = Schema.Struct({
	id: Revision,
	projects: Schema.Array(Project),
	servers: Schema.Array(Server),
	services: Environment,
});
export type WorkspaceSnapshot = typeof WorkspaceSnapshot.Type;

export const Manage = Schema.Union([
	Schema.TaggedStruct("CreateProject", { name: Name }),
	Schema.TaggedStruct("RenameProject", { projectId: Revision, name: Name }),
	Schema.TaggedStruct("ConnectServer", { name: Name }),
	Schema.TaggedStruct("RotateToken", { serverId: Revision }),
]);
export type Manage = typeof Manage.Type;
export const Managed = Schema.Struct({
	id: Revision,
	token: Schema.NullOr(Schema.String),
});
export type Managed = typeof Managed.Type;

const target = { id: Revision, version: Revision };
export const Change = Schema.Union([
	Schema.TaggedStruct("Add", {
		name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,62}$/u)),
		application: Staged,
	}),
	Schema.TaggedStruct("Move", { id: Revision, position: Position }),
	Schema.TaggedStruct("Stage", { ...target, application: Staged }),
	Schema.TaggedStruct("Discard", target),
	Schema.TaggedStruct("Remove", target),
	Schema.TaggedStruct("Deploy", target),
]);
export type Change = typeof Change.Type;

export const ProjectChange = Schema.Struct({
	projectId: Revision,
	change: Change,
});
export const workspacePath = "/api/v1/workspace";
export const daemonPath = "/api/v1/daemon";
export const environmentPath = "/api/v1/environment";
