import { Schema } from "effect";
import { Query } from "effect/ui";

export const Server = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	provider: Schema.String,
	specs: Schema.String,
	loadPercent: Schema.Number,
});
export type Server = typeof Server.Type;

export const ServiceKind = Schema.Literals([
	"site",
	"api",
	"worker",
	"postgres",
	"redis",
	"job",
]);
export type ServiceKind = typeof ServiceKind.Type;

export const ServiceStatus = Schema.Literals(["online", "deploying", "failed"]);
export type ServiceStatus = typeof ServiceStatus.Type;

export const Deployment = Schema.Struct({
	id: Schema.String,
	message: Schema.String,
	commit: Schema.String,
	status: Schema.Literals(["live", "building", "replaced", "failed"]),
	age: Schema.String,
});
export type Deployment = typeof Deployment.Type;

export const Variable = Schema.Struct({
	key: Schema.String,
	value: Schema.String,
});
export type Variable = typeof Variable.Type;

export const CanvasPosition = Schema.Struct({
	column: Schema.Number,
	row: Schema.Number,
});
export type CanvasPosition = typeof CanvasPosition.Type;

export const Service = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	kind: ServiceKind,
	detail: Schema.String,
	status: ServiceStatus,
	position: CanvasPosition,
	serverIds: Schema.Array(Schema.String),
	latestDeployment: Deployment,
	pastDeployments: Schema.Array(Deployment),
	variables: Schema.Array(Variable),
	logs: Schema.Array(Schema.String),
	lastLog: Schema.String,
});
export type Service = typeof Service.Type;

export const Connection = Schema.Struct({
	from: Schema.String,
	to: Schema.String,
});
export type Connection = typeof Connection.Type;

export const Project = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	environment: Schema.String,
	branch: Schema.String,
	latestDeployment: Deployment,
	installCommand: Schema.String,
	servers: Schema.Array(Server),
	services: Schema.Array(Service),
	recentServiceIds: Schema.Array(Schema.String),
	connections: Schema.Array(Connection),
});
export type Project = typeof Project.Type;

export function withServicePosition(
	project: Project,
	serviceId: string,
	position: CanvasPosition,
): Project {
	return {
		...project,
		services: project.services.map((service) =>
			service.id === serviceId ? { ...service, position } : service,
		),
	};
}

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()(
	"ProjectNotFound",
	{ id: Schema.String },
) {}

export const ProjectsTag = Query.Tag("projects");
