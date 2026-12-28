import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { Api } from "./api";
import { AuthHttp } from "./auth/auth-http";
import { AuthLive } from "./auth/auth-live";
import { BetterAuth } from "./auth/better-auth";
import {
	DaemonSocket,
	OfflineServers,
	RegisterHttp,
} from "./daemon/daemon-http";
import { Database } from "./db/database";
import {
	DeploymentLogsLive,
	DeploymentsLive,
} from "./deployments/deployments-live";
import { DomainsLive } from "./domains/domains-live";
import { HealthHttp } from "./health/health-http";
import { InstallHttp } from "./install/install-http";
import { ProjectsLive } from "./projects/projects-live";
import { GitHubLive, ReposLive } from "./repos/repos-live";
import { ServerOffersLive, ServersLive } from "./servers/servers-live";
import { SessionLive } from "./session/session-live";

const Rpc = RpcServer.layerHttp({
	group: FoliumRpc,
	path: "/rpc",
	protocol: "websocket",
}).pipe(
	Layer.provide([
		SessionLive,
		ProjectsLive,
		DeploymentsLive,
		DeploymentLogsLive,
		ServersLive,
		ServerOffersLive,
		ReposLive,
		GitHubLive,
		DomainsLive,
		AuthLive,
	]),
	Layer.provide(RpcSerialization.layerNdjson),
);

const Http = HttpApiBuilder.layer(Api).pipe(
	Layer.provide([HealthHttp, RegisterHttp]),
);

export const Routes = Layer.mergeAll(
	Http,
	AuthHttp,
	InstallHttp,
	DaemonSocket,
	OfflineServers,
	Rpc,
).pipe(Layer.provide(BetterAuth.layer), Layer.provide(Database));
