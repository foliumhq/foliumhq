import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("pricing opens from its own address", async ({ app, request, screen }) => {
	expect(await request.get("/pricing")).toBeOK();
	await app.open("/pricing");
	await expect(screen.getByRole("heading", "Pricing")).toBeVisible();
});
