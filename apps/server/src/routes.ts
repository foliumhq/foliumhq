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
import { PurgeDeleted } from "./deletion/purge-deleted";
import { AppLogs } from "./deployments/app-logs";
import {
	DeploymentLogsLive,
	DeploymentsLive,
} from "./deployments/deployments-live";
import { StuckDeployments } from "./deployments/fail-stuck";
import { StrandedDeployments } from "./deployments/move-stranded";
import { Cloudflare } from "./domains/cloudflare";
import { DirectDomains } from "./domains/direct-domains";
import { DomainChecks } from "./domains/domain-checks";
import { DomainsLive } from "./domains/domains-live";
import { PublishDomainLive } from "./domains/publish-domain";
import { MovedDeployments } from "./domains/retire-moved";
import { GitHubApp } from "./github/github-app";
import { GitHubClient } from "./github/github-client";
import { GitHubHttp } from "./github/github-http";
import { HealthHttp } from "./health/health-http";
import { CreateHostedDatabaseLive } from "./hosting/create-hosted-database";
import { PlanetScale } from "./hosting/planet-scale";
import { PlanetScaleHttp } from "./hosting/planet-scale-http";
import { DatabaseMoves } from "./hosting/settle-moves";
import { InstallHttp } from "./install/install-http";
import { OrganizationsLive } from "./organizations/organizations-live";
import { PreviewHttp } from "./previews/preview-http";
import { Previews } from "./previews/take-next-preview";
import { ProjectsLive } from "./projects/projects-live";
import { GitHub } from "./repos/github";
import { ReadRepoLive } from "./repos/read-repo";
import { ReposLive } from "./repos/repos-live";
import { CheckHostnameLive } from "./servers/check-hostname";
import { ServerOffersLive, ServersLive } from "./servers/servers-live";
import { SessionLive } from "./session/session-live";

const Rpc = RpcServer.layerHttp({
	group: FoliumRpc,
	path: "/rpc",
	protocol: "websocket",
}).pipe(
	Layer.provide([
		SessionLive,
		OrganizationsLive,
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
	Layer.provide(BuildImageLive),
	HttpRouter.provideRequest(CheckHostnameLive),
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
	GitHubHttp,
	PlanetScaleHttp,
	DatabaseMoves,
	ImageHttp,
	ImageCleanup,
	OfflineServers,
	MovedDeployments,
	StrandedDeployments,
	StuckDeployments,
	DomainChecks,
	DirectDomains,
	PurgeDeleted,
	PreviewHttp,
	Previews,
	Rpc,
).pipe(
	Layer.provide([
		BuildImageLive,
		PublishDomainLive,
		CreateHostedDatabaseLive.pipe(Layer.provide(BuildImageLive)),
	]),
	Layer.provide([
		GitHub.layer,
		Builder.layer,
		Cloudflare.layer,
		PlanetScale.layer,
		AppLogs.layer,
	]),
	Layer.provide(GitHubClient.layer),
	Layer.provide(BetterAuth.layer),
	Layer.provide(GitHubApp.layer),
	Layer.provide(Database),
	Layer.provide([FetchHttpClient.layer, BunServices.layer]),
);
