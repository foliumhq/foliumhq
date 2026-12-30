import { DateTime, Duration } from "effect";
import type { Deployment, Phase } from "./deployment";
import { databaseHostNames, type Hosting } from "./hosting";
import type { Service } from "./project";

export type ServiceStatus =
	| "idle"
	| "build"
	| "deploy"
	| "start"
	| "moving"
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

const moveLabels: Record<Hosting["status"], string | null> = {
	creating: "Creating",
	copying: "Copying the data",
	cancelling: "Cancelling the move",
	switching: "Restarting its apps",
	leaving: "Waiting for old connections",
	live: null,
	failed: null,
};

export function isHosted({ hosting }: Service) {
	return (
		hosting?.status === "switching" ||
		hosting?.status === "leaving" ||
		hosting?.status === "live"
	);
}

export function getMoveLabel({ hosting }: Service) {
	if (hosting === null) return null;
	return hosting.status === "creating"
		? `Creating on ${databaseHostNames[hosting.host]}`
		: moveLabels[hosting.status];
}

export function getServiceStatus(service: Service): ServiceStatus {
	const { deployment } = service;
	if (isHosted(service)) return "live";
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
	if (getMoveLabel(service) !== null) return "moving";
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

export function getServiceDomain({ domains }: Service) {
	const live = domains.filter(({ status }) => status === "live");
	const domain = live.find(({ isFolium }) => !isFolium) ?? live[0];
	return domain?.name ?? null;
}

export function getServiceDetail(service: Service) {
	const move = getMoveLabel(service);
	if (move !== null) return move;
	if (isHosted(service)) return getSourceSummary(service);
	if (getShownStatus(service) === "offline") return "Its server is offline";
	const progress =
		service.deployment === null
			? null
			: getProgressLabel(service.deployment, getServiceStatus(service));
	return progress ?? getServiceDomain(service) ?? getSourceSummary(service);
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
