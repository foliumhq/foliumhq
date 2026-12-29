import { CurrentUser } from "@foliumhq/api/auth";
import { Live, Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { BetterAuth } from "../auth/better-auth";
import { previews } from "../db/preview-tables";
import { findService } from "../projects/find-owned";

const findPreview = Effect.fn("findPreview")(function* (serviceId: string) {
	const db = yield* Reader;
	const { id } = yield* findService(serviceId);
	const [preview] = yield* db
		.select()
		.from(previews)
		.where(eq(previews.serviceId, id));
	return preview?.image ?? null;
});

export const PreviewHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const betterAuth = yield* BetterAuth;
		const live = yield* Live;

		yield* router.add("GET", "/api/previews/:serviceId", ({ headers }) =>
			Effect.gen(function* () {
				const { serviceId = "" } = yield* HttpRouter.params;
				const auth = yield* betterAuth.current;
				const session = yield* Effect.tryPromise(() =>
					auth.api.getSession({ headers: new Headers(headers) }),
				);
				if (session === null) return HttpServerResponse.empty({ status: 401 });

				const image = yield* live.read(findPreview(serviceId)).pipe(
					Effect.provideService(CurrentUser, {
						id: session.user.id,
						isAgent: session.session.isCli,
					}),
					Effect.catchTag("NotFound", () => Effect.succeed(null)),
				);
				if (image === null) return HttpServerResponse.empty({ status: 404 });
				return HttpServerResponse.uint8Array(image, {
					contentType: "image/webp",
					headers: { "cache-control": "private, max-age=31536000, immutable" },
				});
			}),
		);
	}),
);
