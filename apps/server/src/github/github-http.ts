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
import { Access, saveAccess } from "./save-access";
import { makeSetupPage } from "./setup-page";

const STATE_COOKIE = "folium_github_setup";

const decodeAccess = Schema.decodeEffect(Schema.fromJsonString(Access));
const decodePush = Schema.decodeEffect(Schema.fromJsonString(Push));

export const GitHubHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const betterAuth = yield* BetterAuth;
		const gitHub = yield* GitHub;
		const gitHubApp = yield* GitHubApp;
		const client = yield* GitHubClient;
		const { publicUrl } = yield* ServerConfig;

		const findUserId = Effect.fnUntraced(function* ({
			headers,
		}: HttpServerRequest.HttpServerRequest) {
			const auth = yield* betterAuth.current;
			const session = yield* Effect.tryPromise(() =>
				auth.api.getSession({ headers: new Headers(headers) }),
			);
			return session?.user.id ?? null;
		});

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
					yield* live.mutation(deployPush(deliveryId, yield* decodePush(json)));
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
			Effect.fnUntraced(function* (request) {
				const userId = yield* findUserId(request);
				if (userId === null) return HttpServerResponse.redirect("/sign-in");
				yield* gitHub.forgetRepos(userId);
				const isBack = request.url.endsWith("?back");
				const count = yield* client.countInstallations(userId);
				if (Option.isSome(count) && !(isBack && count.value > 0)) {
					return HttpServerResponse.redirect(yield* client.getInstallPage);
				}
				if (yield* gitHubApp.canCreate(userId)) {
					return HttpServerResponse.redirect("/api/github/setup");
				}
				if (Option.isNone(yield* gitHubApp.keys)) {
					return HttpServerResponse.text(
						"This Folium has no GitHub App yet. The person who runs it can create one.",
						{ status: 404 },
					);
				}
				if (isBack) return HttpServerResponse.redirect("/app");

				const auth = yield* betterAuth.current;
				const { headers, response } = yield* Effect.tryPromise(() =>
					auth.api.linkSocialAccount({
						body: {
							provider: "github",
							callbackURL: "/api/github/connect?back",
						},
						headers: new Headers(request.headers),
						returnHeaders: true,
					}),
				);
				return HttpServerResponse.fromWeb(
					new Response(null, {
						status: 302,
						headers: [
							["location", response.url],
							...headers
								.getSetCookie()
								.map((cookie): [string, string] => ["set-cookie", cookie]),
						],
					}),
				);
			}),
		);

		const setupCookie = {
			path: "/api/github/setup",
			httpOnly: true,
			sameSite: "lax",
			secure: publicUrl.protocol === "https:",
		} as const;
		const setupClosed = HttpServerResponse.text(
			"This Folium already has a GitHub App, or only its first user can create one.",
			{ status: 403 },
		);

		yield* router.add(
			"GET",
			"/api/github/setup",
			Effect.fnUntraced(function* (request) {
				const userId = yield* findUserId(request);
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
				const userId = yield* findUserId(request);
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
