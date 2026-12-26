import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "./api";
import { HealthHttp } from "./health/health-http";

export const Routes = HttpApiBuilder.layer(Api).pipe(Layer.provide(HealthHttp));
