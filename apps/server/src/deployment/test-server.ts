import { BunHttpServer } from "@effect/platform-bun";
import { ConfigProvider, Layer, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { DeploymentRoutes } from "./routes";

export function testServer(database: string) {
	const origin = "http://localhost:3002";
	const invite = crypto.randomUUID();
	const config = ConfigProvider.fromUnknown({
		DATABASE_URL: database,
		BETTER_AUTH_URL: origin,
		BETTER_AUTH_SECRET: crypto.randomUUID(),
		FOLIUM_TOKEN: invite,
	});
	const { handler, dispose } = HttpRouter.toWebHandler(
		DeploymentRoutes.pipe(
			Layer.provide(ConfigProvider.layer(config)),
			Layer.provide(BunHttpServer.layerHttpServices),
		),
		{ disableLogger: true },
	);
	const post = (
		path: string,
		body: unknown,
		headers: Record<string, string> = {},
	) =>
		handler(
			new Request(origin + path, {
				method: "POST",
				headers: { origin, "Content-Type": "application/json", ...headers },
				body: JSON.stringify(body),
			}),
		);
	const register = async () => {
		const response = await post(
			"/api/auth/sign-up/email",
			{
				name: "Operator",
				email: `${crypto.randomUUID()}@example.org`,
				password: crypto.randomUUID(),
			},
			{ "x-folium-invite": invite },
		);
		if (!response.ok) throw new Error(`Signup failed (${response.status})`);
		const user = Schema.decodeUnknownSync(
			Schema.Struct({ user: Schema.Struct({ id: Schema.String }) }),
		)(await response.json());
		return {
			userId: user.user.id,
			cookie: response.headers
				.getSetCookie()
				.map((value) => value.split(";")[0])
				.join("; "),
		};
	};
	return { post, register, dispose };
}
