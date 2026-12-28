import { BunServices } from "@effect/platform-bun";
import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { Api } from "./api";
import { AuthHttp } from "./auth/auth-http";
import { AuthLive } from "./auth/auth-live";
import { BetterAuth } from "./auth/better-auth";
import { BuildImageLive, ImageCleanup } from "./builds/build-image-live";
import { Builder } from "./builds/builder";
import {
	DaemonSocket,
	ImageHttp,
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
import { GitHub } from "./repos/github";
import { ReadRepoLive } from "./repos/read-repo";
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
	Layer.provide(ReadRepoLive),
	Layer.provide(BuildImageLive),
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
	ImageHttp,
	ImageCleanup,
	OfflineServers,
	Rpc,
).pipe(
	Layer.provide([BetterAuth.layer, GitHub.layer, Builder.layer]),
	Layer.provide(Database),
	Layer.provide([FetchHttpClient.layer, BunServices.layer]),
);
