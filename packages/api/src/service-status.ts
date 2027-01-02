import { DateTime, Duration } from "effect";
import type { Deployment, Phase } from "./deployment";
import type { Service } from "./project";

export type ServiceStatus =
	| "idle"
	| "build"
	| "deploy"
	| "start"
	| "live"
	| "offline"
	| "failed";

export const phaseNames = ["build", "deploy", "start"] as const;
export type PhaseName = (typeof phaseNames)[number];

export const deploymentLabels: Record<Deployment["status"], string> = {
	running: "Deploying",
	live: "Live",
	failed: "Failed",
	cancelled: "Cancelled",
	replaced: "Replaced",
};

export function getServiceStatus({ deployment }: Service): ServiceStatus {
	if (deployment === null) return "idle";
	if (deployment.status === "cancelled") return "idle";
	if (deployment.status === "replaced") return "idle";
	if (deployment.status === "failed") return "failed";
	if (deployment.status === "live") return "live";
	if (deployment.build.status !== "done") return "build";
	if (deployment.deploy.status !== "done") return "deploy";
	return "start";
}

export function getShownStatus(service: Service): ServiceStatus {
	const status = getServiceStatus(service);
	const isWaiting =
		status === "deploy" && service.deployment?.deploy.status === "waiting";
	const isMoving = isDeploying(service) && !isWaiting;
	if (service.isServerOffline && !isMoving) return "offline";
	if (isDeploying(service)) return status;
	return service.isServing ? "live" : status;
}

export function isPinned({ placement, kind }: Service) {
	return (
		!placement.isAutomatic ||
		(kind === "database" && placement.serverIds.length > 0)
	);
}

export function isDeploying(service: Service) {
	const status = getServiceStatus(service);
	return status === "build" || status === "deploy" || status === "start";
}

function getSourceSummary({ source, port }: Service) {
	switch (source._tag) {
		case "Database":
			return `${source.engine === "postgres" ? "Postgres" : "Redis"} ${source.version}`;
		case "Image":
			return source.image;
		case "Repo":
			return port === null ? source.summary : `Private · port ${port}`;
	}
}

export function getProgressLabel(
	deployment: Deployment,
	status: ServiceStatus,
) {
	switch (status) {
		case "build":
			return "Building";
		case "deploy":
			return deployment.deploy.status === "waiting"
				? `Waiting for ${deployment.deploy.where ?? "a server"}`
				: `Deploying to ${deployment.deploy.where}`;
		case "start":
			return "Starting";
		case "failed":
			return deployment.error ?? "Failed";
		default:
			return null;
	}
}

export function getServiceDomain({ domains, isServing }: Service) {
	if (!isServing) return null;
	const live = domains.filter(({ status }) => status === "live");
	const domain = live.find(({ isFolium }) => !isFolium) ?? live[0];
	return domain?.name ?? null;
}

export function getServiceDetail(service: Service) {
	if (getShownStatus(service) === "offline") return "Its server is offline";
	const progress =
		service.deployment === null
			? null
			: getProgressLabel(service.deployment, getServiceStatus(service));
	if (progress !== null) return progress;
	const summary = getServiceDomain(service) ?? getSourceSummary(service);
	return service.publicAccess === null ? summary : `${summary} · Public`;
}

export function getPhaseStatus(deployment: Deployment, name: PhaseName) {
	const { status } = deployment[name];
	const isUnfinished = status === "running" || status === "waiting";
	if (isUnfinished && deployment.status === "failed") return "failed";
	if (isUnfinished && deployment.status === "cancelled") return "pending";
	const isBuilding = deployment.build.status !== "done";
	return name === "deploy" && status === "waiting" && isBuilding
		? "pending"
		: status;
}

export function getPhaseDuration({ startedAt, finishedAt }: Phase) {
	if (startedAt === null || finishedAt === null) return null;
	const seconds = Math.round(
		Duration.toSeconds(DateTime.distance(startedAt, finishedAt)),
	);
	return seconds < 60
		? `${seconds}s`
		: `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
