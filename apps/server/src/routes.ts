import { BunServices } from "@effect/platform-bun";
import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import type { Handler } from "@foliumhq/live/action";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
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
import { DashboardHttp } from "./dashboard-http";
import { Database } from "./db/database";
import {
	DeploymentLogsLive,
	DeploymentsLive,
} from "./deployments/deployments-live";
import { Cloudflare } from "./domains/cloudflare";
import { DomainChecks } from "./domains/domain-checks";
import { DomainsLive } from "./domains/domains-live";
import { PublishDomainLive } from "./domains/publish-domain";
import { MovedDeployments } from "./domains/retire-moved";
import { HealthHttp } from "./health/health-http";
import { InstallHttp } from "./install/install-http";
import { PreviewHttp } from "./previews/preview-http";
import { Previews } from "./previews/take-next-preview";
import { ProjectsLive } from "./projects/projects-live";
import { GitHub } from "./repos/github";
import { ReadRepoLive } from "./repos/read-repo";
import { ReposLive } from "./repos/repos-live";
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
		DomainsLive,
		AuthLive,
	]),
	Layer.provide(ReadRepoLive),
	Layer.provide(RpcSerialization.layerNdjson),
);

const Http = HttpApiBuilder.layer(Api).pipe(
	Layer.provide([HealthHttp, RegisterHttp]),
);

const DaemonActions = Layer.effectContext(
	Effect.context<Handler<"BuildImage"> | Handler<"PublishDomain">>(),
);

export const Routes = Layer.mergeAll(
	Http,
	AuthHttp,
	InstallHttp,
	DashboardHttp,
	DaemonSocket.pipe(HttpRouter.provideRequest(DaemonActions)),
	ImageHttp,
	ImageCleanup,
	OfflineServers,
	MovedDeployments,
	DomainChecks,
	PreviewHttp,
	Previews,
	Rpc,
).pipe(
	Layer.provide([BuildImageLive, PublishDomainLive]),
	Layer.provide([
		BetterAuth.layer,
		GitHub.layer,
		Builder.layer,
		Cloudflare.layer,
	]),
	Layer.provide(Database),
	Layer.provide([FetchHttpClient.layer, BunServices.layer]),
);
