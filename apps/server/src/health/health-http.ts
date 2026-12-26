import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";

export const HealthHttp = HttpApiBuilder.group(Api, "health", (handlers) =>
	handlers.handle("check", () => Effect.succeed({ status: "ok" as const })),
);
