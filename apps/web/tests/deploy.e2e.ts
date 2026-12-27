import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("a visitor opens the workspace and a deploy goes live", async ({
	app,
	screen,
}) => {
	await app.open("/");
	await screen.getByRole("link", "Open workspace").first().tap();
	await expect(screen.getByRole("button", "Back to site")).toBeVisible();

	await screen.getByRole("button", "Simulate deploy").tap();
	await expect(screen.getByRole("status")).toHaveText("Deploying to app-1");
	await expect(screen.getByRole("button", "Replay")).toBeVisible({
		timeout: 20_000,
	});

	await screen.getByRole("button", "Back to site").tap();
	await expect(screen.getByRole("button", "Open workspace")).toBeVisible();
});
