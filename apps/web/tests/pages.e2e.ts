import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("every page opens from its own address", async ({ app, screen }) => {
	await app.open("/pricing");
	await expect(screen.getByRole("heading", "Pricing")).toBeVisible();

	await app.open("/p/storefront");
	await expect(screen.getByRole("button", "Simulate deploy")).toBeVisible();
});
