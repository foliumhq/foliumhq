import { HttpApi } from "effect/http-api";
import { HealthApi } from "./health/health-api";

export class Api extends HttpApi.make("foliumhq").add(HealthApi) {}
