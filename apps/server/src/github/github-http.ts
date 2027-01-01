import type { Handler } from "@foliumhq/live/action";
import { Live } from "@foliumhq/live/live";
import { Effect, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import {
	HttpRouter,
	type HttpServerRequest,
	HttpServerResponse,
} from "effect/http";
import { BetterAuth } from "../auth/better-auth";
import { ServerConfig } from "../config";
import { GitHub } from "../repos/github";
import { deployPush, Push } from "./deploy-push";
import { GitHubApp } from "./github-app";
import { GitHubClient } from "./github-client";
import { CheckRun, CheckSuite, rerunCheck, rerunSuite } from "./rerun-check";
import { Access, saveAccess } from "./save-access";
import { makeSetupPage } from "./setup-page";

const STATE_COOKIE = "folium_github_setup";
const RETURN_COOKIE = "folium_github_return";

const decodeAccess = Schema.decodeEffect(Schema.fromJsonString(Access));
const decodeCheckRun = Schema.decodeEffect(Schema.fromJsonString(CheckRun));
const decodeCheckSuite = Schema.decodeEffect(Schema.fromJsonString(CheckSuite));
const decodePush = Schema.decodeEffect(Schema.fromJsonString(Push));

export const GitHubHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const betterAuth = yield* BetterAuth;
		const gitHub = yield* GitHub;
		const gitHubApp = yield* GitHubApp;
		const client = yield* GitHubClient;
		const { publicUrl } = yield* ServerConfig;
		const actions = yield* Effect.context<Handler<"BuildImage">>();

		const returnCookie = {
			path: "/api/github",
			httpOnly: true,
			sameSite: "lax",
			secure: publicUrl.protocol === "https:",
		} as const;
		const setupCookie = { ...returnCookie, path: "/api/github/setup" };
		const readQuery = ({ url }: HttpServerRequest.HttpServerRequest) =>
			new URL(url, publicUrl).searchParams;
		const findReturnPage = (request: HttpServerRequest.HttpServerRequest) => {
			const { referer = "" } = request.headers;
			if (readQuery(request).has("back") || !URL.canParse(referer)) return null;
			const { origin, pathname } = new URL(referer);
			return origin === publicUrl.origin ? `${origin}${pathname}` : null;
		};

		yield* router.add(
			"POST",
			"/api/github/webhook",
			Effect.fnUntraced(function* (request) {
				const body = new Uint8Array(yield* request.arrayBuffer);
				const {
					"x-hub-signature-256": signature = "",
					"x-github-event": event = "",
					"x-github-delivery": deliveryId = "",
				} = request.headers;
				if (!(yield* gitHubApp.isFromGitHub(body, signature))) {
					return HttpServerResponse.empty({ status: 401 });
				}
				const json = new TextDecoder().decode(body);
				if (event === "push") {
					yield* live
						.mutation(deployPush(deliveryId, yield* decodePush(json)))
						.pipe(Effect.provideContext(actions));
				}
				if (event === "check_run") {
					yield* live
						.mutation(rerunCheck(yield* decodeCheckRun(json)))
						.pipe(Effect.provideContext(actions));
				}
				if (event === "check_suite") {
					yield* live
						.mutation(rerunSuite(yield* decodeCheckSuite(json)))
						.pipe(Effect.provideContext(actions));
				}
				if (event.startsWith("installation")) {
					yield* live.mutation(saveAccess(yield* decodeAccess(json)));
				}
				return HttpServerResponse.empty();
			}),
		);

		yield* router.add(
			"GET",
			"/api/github/connect",
			Effect.fnUntraced(
				function* (request) {
					const userId = yield* betterAuth.findUserId(request);
					if (yield* gitHubApp.canCreate(userId)) {
						return HttpServerResponse.redirect("/api/github/setup");
					}
					if (Option.isNone(yield* gitHubApp.keys)) {
						return HttpServerResponse.text(
							"This Folium has no GitHub App yet. The person who runs it can create one.",
							{ status: 404 },
						);
					}
					const query = readQuery(request);
					const repo = query.get("repo");
					if (userId !== null) {
						yield* gitHub.forgetRepos(userId);
						if (yield* client.isConnected(userId)) {
							return HttpServerResponse.redirect(
								yield* gitHub.getAddPage(userId, repo),
							);
						}
					}
					if (query.has("back")) return HttpServerResponse.redirect("/app");

					const auth = yield* betterAuth.current;
					const back = new URLSearchParams({
						back: "",
						...(repo !== null && { repo }),
					});
					const options = {
						body: {
							provider: "github",
							callbackURL: `/api/github/connect?${back.toString()}`,
						},
						headers: new Headers(request.headers),
						returnHeaders: true,
					} as const;
					const { headers, response } = yield* Effect.tryPromise(() =>
						userId === null
							? auth.api.signInSocial(options)
							: auth.api.linkSocialAccount(options),
					);
					return HttpServerResponse.fromWeb(
						new Response(null, {
							status: 302,
							headers: [
								["location", response.url ?? "/app"],
								...headers
									.getSetCookie()
									.map((cookie): [string, string] => ["set-cookie", cookie]),
							],
						}),
					);
				},
				(response, request) => {
					const page = findReturnPage(request);
					return page === null
						? response
						: Effect.flatMap(
								response,
								HttpServerResponse.setCookie(RETURN_COOKIE, page, returnCookie),
							);
				},
			),
		);

		yield* router.add(
			"GET",
			"/api/github/installed",
			Effect.fnUntraced(function* (request) {
				const userId = yield* betterAuth.findUserId(request);
				if (userId !== null) yield* gitHub.forgetRepos(userId);
				return HttpServerResponse.redirect(
					request.cookies[RETURN_COOKIE] ?? "/app",
				);
			}),
		);

		const setupClosed = HttpServerResponse.text(
			"This Folium already has a GitHub App, or only its first user can create one.",
			{ status: 403 },
		);

		yield* router.add(
			"GET",
			"/api/github/setup",
			Effect.fnUntraced(function* (request) {
				const userId = yield* betterAuth.findUserId(request);
				if (!(yield* gitHubApp.canCreate(userId))) return setupClosed;
				const state = SecureRandom.randomHexUnsafe(32);
				const { searchParams } = new URL(request.url, publicUrl);
				const page = makeSetupPage(
					publicUrl,
					state,
					searchParams.get("organization"),
				);
				return yield* HttpServerResponse.html(page).pipe(
					HttpServerResponse.setCookie(STATE_COOKIE, state, setupCookie),
				);
			}),
		);

		yield* router.add(
			"GET",
			"/api/github/setup/done",
			Effect.fnUntraced(function* (request) {
				const userId = yield* betterAuth.findUserId(request);
				const { searchParams } = new URL(request.url, publicUrl);
				const state = Option.fromNullishOr(request.cookies[STATE_COOKIE]);
				const isOurs = Option.contains(state, searchParams.get("state"));
				if (!isOurs || !(yield* gitHubApp.canCreate(userId))) {
					return setupClosed;
				}
				yield* gitHubApp.create(searchParams.get("code") ?? "");
				return HttpServerResponse.redirect(
					userId === null
						? yield* client.getInstallPage
						: "/api/github/connect",
				);
			}),
		);
	}),
);
