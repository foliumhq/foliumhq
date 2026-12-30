import type {
	Project,
	ProjectStatus,
	ProjectSummary,
	Service,
} from "./project";
import {
	getServiceDomain,
	getServiceStatus,
	getShownStatus,
	type ServiceStatus,
} from "./service-status";

const statuses: Record<ServiceStatus, ProjectStatus> = {
	idle: "idle",
	build: "deploying",
	deploy: "deploying",
	start: "deploying",
	moving: "live",
	live: "live",
	offline: "failed",
	failed: "failed",
};

function getStatus(service: Service) {
	const status = getServiceStatus(service);
	return statuses[status === "failed" ? status : getShownStatus(service)];
}

export function summarizeProject(project: Project): ProjectSummary {
	const services = project.services.map((service) => ({
		id: service.id,
		name: service.name,
		kind: service.kind,
		position: service.position,
		status: getStatus(service),
	}));
	const summary = {
		id: project.id,
		name: project.name,
		services,
		connections: project.connections,
	};

	const offline = project.services.find(
		(service) => getShownStatus(service) === "offline",
	);
	if (offline !== undefined) {
		const detail = `${offline.name}’s server is offline`;
		return { ...summary, status: "failed", detail };
	}
	const failed = services.find(({ status }) => status === "failed");
	if (failed !== undefined) {
		return { ...summary, status: "failed", detail: `${failed.name} failed` };
	}
	const unread = project.imports.find(({ status }) => status === "failed");
	if (unread !== undefined) {
		return { ...summary, status: "failed", detail: `${unread.repo} failed` };
	}
	const isReading = project.imports.some(({ status }) => status === "reading");
	if (isReading || services.some(({ status }) => status === "deploying")) {
		return { ...summary, status: "deploying", detail: "Deploying" };
	}
	const isLive = services.some(({ status }) => status === "live");
	const domains = project.services.flatMap(
		(service) => getServiceDomain(service) ?? [],
	);
	return {
		...summary,
		status: isLive ? "live" : "idle",
		detail: domains[0] ?? "",
	};
}
