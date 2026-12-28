import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("every page opens from its own address", async ({
	app,
	request,
	screen,
}) => {
	expect(await request.get("/pricing")).toBeOK();
	await app.open("/pricing");
	await expect(screen.getByRole("heading", "Pricing")).toBeVisible();

	expect((await request.get("/deploy")).status).toBe(404);
	expect((await request.get("/p/storefront")).status).toBe(404);
});
