import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("a visitor simulates a deploy in the demo", async ({ app, screen }) => {
	await app.open("/");
	await expect(screen.getByRole("link", "Sign in")).toHaveAttribute(
		"href",
		/^https?:\/\//u,
	);
	await screen.getByRole("link", "Try the demo").first().tap();
	await expect(screen.getByRole("button", "Back to site")).toBeVisible();

	await screen.getByRole("button", "Simulate deploy").tap();
	await expect(screen.getByRole("status")).toHaveText("Deploying to app-1");
	await expect(screen.getByRole("button", "Replay")).toBeVisible({
		timeout: 20_000,
	});

	await screen.getByRole("button", "Back to site").tap();
	await expect(screen.getByRole("button", "Open demo")).toBeVisible();
});
