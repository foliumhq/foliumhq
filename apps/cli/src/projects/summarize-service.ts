import type { Service } from "@foliumhq/api/project";
import {
	getServiceDetail,
	getServiceDomain,
	getServiceStatus,
	type ServiceStatus,
} from "@foliumhq/api/service-status";
import { formatTable } from "../format-table";

const labels: Record<ServiceStatus, string> = {
	idle: "Not deployed",
	build: "Building",
	deploy: "Deploying",
	start: "Starting",
	live: "Live",
	failed: "Failed",
};

export const getServiceError = ({ deployment, domains }: Service) =>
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
		url: domain === null ? null : `https://${domain}`,
		error: getServiceError(service),
		source: service.source,
		port: service.port,
		serverIds: service.placement.serverIds,
		commit: service.deployment?.commit ?? null,
	};
};

export const formatServices = (services: ReadonlyArray<Service>) =>
	formatTable(
		services.map((service) => {
			const status = getServiceStatus(service);
			const domain = getServiceDomain(service);
			return [
				service.name,
				labels[status],
				status === "live" && domain !== null
					? `https://${domain}`
					: getServiceDetail(service),
			];
		}),
	);
