import type { Deployment } from "@foliumhq/api/deployment";

export const isAwaitingServer = ({ status, deploy }: Deployment) =>
	status === "running" && deploy.status === "waiting" && deploy.where === null;
