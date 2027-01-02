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
import { Autumn } from "./billing/autumn";
import { BillingHttp } from "./billing/billing-http";
import { BillingLive, PlansLive } from "./billing/billing-live";
import { DeleteCustomerLive } from "./billing/delete-customer";
import { BuildCache } from "./builds/build-cache";
import {
	BuildImageLive,
	ImageBucketCleanup,
	ImageCleanup,
} from "./builds/build-image-live";
import { Builder } from "./builds/builder";
import { ImageBucket } from "./builds/image-bucket";
import { RemoveCacheLive } from "./builds/remove-cache";
import { SaveCacheLive } from "./builds/save-cache";
import {
	DaemonSocket,
	ImageHttp,
	OfflineServers,
	RegisterHttp,
} from "./daemon/daemon-http";
import { DashboardHttp } from "./dashboard-http";
import { DatabasesLive } from "./databases/databases-live";
import { Queries } from "./databases/queries";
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
import { MovedDeployments } from "./domains/retire-moved";
import { RelayRoutes } from "./domains/send-routes";
import { GitHubApp } from "./github/github-app";
import { GitHubClient } from "./github/github-client";
import { GitHubHttp } from "./github/github-http";
import { GitHubChecks } from "./github/report-checks";
import { HealthHttp } from "./health/health-http";
import { InstallHttp } from "./install/install-http";
import { ExpiredLinks } from "./network/connect-servers";
import { OrganizationsLive } from "./organizations/organizations-live";
import { PublicPortsLive } from "./ports/public-ports-live";
import { PreviewHttp } from "./previews/preview-http";
import { Previews } from "./previews/take-next-preview";
import { ProjectsLive } from "./projects/projects-live";
import { GitHub } from "./repos/github";
import { ReadRepoLive } from "./repos/read-repo";
import { ReposLive } from "./repos/repos-live";
import { CheckHostnameLive } from "./servers/check-hostname";
import { ServerOffersLive, ServersLive } from "./servers/servers-live";
import { SessionLive } from "./session/session-live";
import { ScanVariablesLive } from "./suggestions/scan-variables";
import { FilesSocket } from "./volumes/files-socket";
import { VolumeFiles } from "./volumes/volume-files";
import { VolumesLive } from "./volumes/volumes-live";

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
		DatabasesLive,
		ServersLive,
		ServerOffersLive,
		ReposLive,
		DomainsLive,
		PublicPortsLive,
		VolumesLive,
		PlansLive,
		BillingLive,
		AuthLive,
	]),
	Layer.provide([ReadRepoLive, DeleteCustomerLive]),
	Layer.provide(RpcSerialization.layerNdjson),
);

const Http = HttpApiBuilder.layer(Api).pipe(
	Layer.provide([HealthHttp, RegisterHttp]),
	Layer.provide(BuildImageLive),
	HttpRouter.provideRequest(CheckHostnameLive),
);

const DaemonActions = Layer.effectContext(
	Effect.context<Handler<"BuildImage">>(),
);

export const Routes = Layer.mergeAll(
	Http,
	AuthHttp,
	BillingHttp,
	InstallHttp,
	DashboardHttp,
	DaemonSocket.pipe(HttpRouter.provideRequest(DaemonActions)),
	FilesSocket,
	GitHubHttp,
	GitHubChecks,
	ImageHttp,
	ImageCleanup,
	ImageBucketCleanup,
	OfflineServers,
	ExpiredLinks,
	MovedDeployments,
	StrandedDeployments,
	StuckDeployments,
	DomainChecks,
	DirectDomains,
	RelayRoutes,
	PurgeDeleted,
	PreviewHttp,
	Previews,
	Rpc,
).pipe(
	Layer.provide(BuildImageLive),
	Layer.provide([SaveCacheLive, RemoveCacheLive, ScanVariablesLive]),
	Layer.provide([
		GitHub.layer,
		Builder.layer,
		BuildCache.layer,
		ImageBucket.layer,
		Cloudflare.layer,
		AppLogs.layer,
		VolumeFiles.layer,
		Queries.layer,
		Autumn.layer,
	]),
	Layer.provide(GitHubClient.layer),
	Layer.provide(BetterAuth.layer),
	Layer.provide(GitHubApp.layer),
	Layer.provide(Database),
	Layer.provide([FetchHttpClient.layer, BunServices.layer]),
);
