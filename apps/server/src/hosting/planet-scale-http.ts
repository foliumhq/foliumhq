import { CurrentUser } from "@foliumhq/api/auth";
import type { Handler } from "@foliumhq/live/action";
import { Live } from "@foliumhq/live/live";
import { Effect, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpRouter, HttpServerResponse } from "effect/http";
import type { BetterAuth } from "../auth/better-auth";
import { findUserId } from "../auth/find-user-id";
import { ServerConfig } from "../config";
import { findProject, findService } from "../projects/find-owned";
import { saveAccount } from "./host-accounts";
import { moveDatabase } from "./move-database";
import { PlanetScale } from "./planet-scale";

const STATE_COOKIE = "folium_planetscale_state";
const SERVICE_COOKIE = "folium_planetscale_service";

const makeContinuePage = (serviceId: string) => `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Move to PlanetScale</title>
<p>Sign in to PlanetScale to move this database there.</p>
<a href="/api/planetscale/connect?service=${encodeURIComponent(serviceId)}">Continue</a>`;

const findServiceProject = Effect.fn("findServiceProject")(function* (
	serviceId: string,
) {
	const { projectId } = yield* findService(serviceId);
	return yield* findProject(projectId);
});

export const PlanetScaleHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const planetScale = yield* PlanetScale;
		const { publicUrl } = yield* ServerConfig;
		const services = yield* Effect.context<
			Handler<"CreateHostedDatabase"> | BetterAuth | Live
		>();
		const cookie = {
			path: "/api/planetscale",
			httpOnly: true,
			sameSite: "lax",
			secure: publicUrl.protocol === "https:",
		} as const;

		yield* router.add(
			"GET",
			"/api/planetscale/connect",
			Effect.fnUntraced(function* (request) {
				const { "sec-fetch-site": from = "none" } = request.headers;
				const userId = yield* findUserId(request);
				const serviceId = new URL(request.url, publicUrl).searchParams.get(
					"service",
				);
				const { getAuthorizeUrl } = planetScale;
				if (Option.isNone(getAuthorizeUrl) || serviceId === null) {
					return HttpServerResponse.empty({ status: 404 });
				}
				if (userId === null) return HttpServerResponse.redirect("/app");
				if (from !== "same-origin" && from !== "none") {
					return HttpServerResponse.html(makeContinuePage(serviceId)).pipe(
						HttpServerResponse.setHeader("x-frame-options", "DENY"),
					);
				}
				const state = SecureRandom.randomHexUnsafe(32);
				return yield* HttpServerResponse.redirect(
					getAuthorizeUrl.value(state),
				).pipe(
					HttpServerResponse.setCookie(STATE_COOKIE, state, cookie),
					Effect.flatMap(
						HttpServerResponse.setCookie(SERVICE_COOKIE, serviceId, cookie),
					),
				);
			}, Effect.provideContext(services)),
		);

		yield* router.add(
			"GET",
			"/api/planetscale/done",
			Effect.fnUntraced(function* (request) {
				const userId = yield* findUserId(request);
				const { searchParams } = new URL(request.url, publicUrl);
				const { [STATE_COOKIE]: state = "", [SERVICE_COOKIE]: serviceId = "" } =
					request.cookies;
				if (
					userId === null ||
					state === "" ||
					state !== searchParams.get("state")
				) {
					return HttpServerResponse.text(
						"This link has expired. Start the move again from the canvas.",
						{ status: 403 },
					);
				}
				const asUser = Effect.provideService(CurrentUser, {
					id: userId,
					isAgent: false,
				});
				const project = yield* live.read(
					findServiceProject(serviceId).pipe(asUser),
				);
				const code = searchParams.get("code");
				if (code !== null) {
					const tokens = yield* planetScale.exchange(code);
					yield* saveAccount(project.organizationId, tokens);
					yield* live.mutation(
						moveDatabase(serviceId, "planetscale").pipe(asUser),
					);
				}
				return HttpServerResponse.redirect(`/p/${project.id}`).pipe(
					HttpServerResponse.expireCookieUnsafe(STATE_COOKIE, cookie),
				);
			}, Effect.provideContext(services)),
		);
	}),
);
