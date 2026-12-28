import { DeploymentLogsRpc, DeploymentsRpc } from "./deployment";
import { DomainsRpc } from "./domain";
import { ProjectsRpc } from "./project";
import { GitHubRpc, ReposRpc } from "./repo";
import { ServerOffersRpc, ServersRpc } from "./server";
import { SessionRpc } from "./session";

export const FoliumRpc = SessionRpc.merge(
	ProjectsRpc,
	DeploymentsRpc,
	DeploymentLogsRpc,
	ServersRpc,
	ServerOffersRpc,
	ReposRpc,
	GitHubRpc,
	DomainsRpc,
);
