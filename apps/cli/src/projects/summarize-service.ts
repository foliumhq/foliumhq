import type { Service } from "@foliumhq/api/project";
import {
	getServiceDetail,
	getServiceDomain,
	getServiceStatus,
	getShownStatus,
	type ServiceStatus,
} from "@foliumhq/api/service-status";
import { formatTable } from "../format-table";

const labels: Record<ServiceStatus, string> = {
	idle: "Not deployed",
	build: "Building",
	deploy: "Deploying",
	start: "Starting",
	moving: "Moving",
	live: "Live",
	offline: "Offline",
	failed: "Failed",
};

const getServiceError = ({ deployment, domains }: Service) =>
	deployment?.status === "failed"
		? (deployment.error ?? "Failed")
		: (domains.find(({ status }) => status === "failed")?.error ?? null);

export const summarizeService = (service: Service) => {
	const domain = getServiceDomain(service);
	return {
		name: service.name,
		id: service.id,
		kind: service.kind,
		status: getServiceStatus(service),
		isServing: service.isServing,
		isServerOffline: service.isServerOffline,
		url: domain === null ? null : `https://${domain}`,
		internalAddress: service.internalAddress,
		error: getServiceError(service),
		source: service.source,
		port: service.port,
		hosting: service.hosting,
		serverIds: service.placement.serverIds,
		commit: service.deployment?.commit ?? null,
	};
};

export const formatServices = (services: ReadonlyArray<Service>) =>
	formatTable(
		services.map((service) => {
			const status = getShownStatus(service);
			const hasFailed = service.deployment?.status === "failed";
			const domain = getServiceDomain(service);
			return [
				service.name,
				labels[status],
				status === "live" && !hasFailed && domain !== null
					? `https://${domain}`
					: getServiceDetail(service),
			];
		}),
	);
