import { SessionRpc } from "@foliumhq/api/session";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { Api } from "./api";
import { AuthHttp } from "./auth/auth-http";
import { AuthLive } from "./auth/auth-live";
import { BetterAuth } from "./auth/better-auth";
import { Database } from "./db/database";
import { HealthHttp } from "./health/health-http";
import { LiveProjectsRpc, ProjectsLive } from "./projects/projects-live";
import { SessionLive } from "./session/session-live";

const Rpc = RpcServer.layerHttp({
	group: SessionRpc.merge(LiveProjectsRpc),
	path: "/rpc",
	protocol: "websocket",
}).pipe(
	Layer.provide([SessionLive, ProjectsLive, AuthLive]),
	Layer.provide(RpcSerialization.layerNdjson),
);

const Http = HttpApiBuilder.layer(Api).pipe(Layer.provide(HealthHttp));

export const Routes = Layer.mergeAll(Http, AuthHttp, Rpc).pipe(
	Layer.provide(BetterAuth.layer),
	Layer.provide(Database),
);
