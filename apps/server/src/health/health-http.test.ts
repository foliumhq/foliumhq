import { afterAll, expect, test } from "bun:test";
import { BunHttpServer } from "@effect/platform-bun";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { Routes } from "../routes";

const { handler, dispose } = HttpRouter.toWebHandler(
	Routes.pipe(Layer.provide(BunHttpServer.layerHttpServices)),
	{ disableLogger: true },
);

afterAll(dispose);

test("GET /health says ok", async () => {
	const response = await handler(new Request("http://localhost/health"));

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({ status: "ok" });
});
