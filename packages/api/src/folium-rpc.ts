import { DatabasesRpc } from "./database";
import { DeploymentLogsRpc, DeploymentsRpc } from "./deployment";
import { DomainsRpc } from "./domain";
import { OrganizationsRpc } from "./organization";
import { BillingRpc, PlansRpc } from "./plan";
import { ProjectsRpc } from "./project";
import { PublicPortsRpc } from "./public-port";
import { ReposRpc } from "./repo";
import { ServerOffersRpc, ServersRpc } from "./server";
import { SessionRpc } from "./session";
import { VolumesRpc } from "./volume";

export const FoliumRpc = SessionRpc.merge(
	OrganizationsRpc,
	ProjectsRpc,
	DeploymentsRpc,
	DeploymentLogsRpc,
	DatabasesRpc,
	ServersRpc,
	ServerOffersRpc,
	ReposRpc,
	DomainsRpc,
	PublicPortsRpc,
	VolumesRpc,
	PlansRpc,
	BillingRpc,
);
