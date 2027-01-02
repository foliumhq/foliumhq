import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("someone edits a config file in a volume, then gives another service one", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^worker Live/).tap();
	await screen.getByRole("tab", "Volumes").tap();
	await screen.getByRole("button", /config\.yml/).tap();
	const editor = screen.getByRole("textbox", "config.yml");
	await editor.fill("server:\n  listen: 0.0.0.0:9000\n");
	await screen.getByRole("button", "Save and redeploy").tap();
	await expect(screen.getByRole("button", "Save and redeploy")).toBeDisabled();
	await screen.getByRole("button", "Full screen").tap();
	await expect(editor).toHaveValue("server:\n  listen: 0.0.0.0:9000\n");
	await screen.getByRole("button", "Exit full screen").tap();

	await screen.getByRole("button", /^api Live/).tap();
	await screen.getByRole("tab", "Volumes").tap();
	await screen.getByRole("textbox", "Folder to keep").fill("/data");
	await screen.getByRole("button", "Add and redeploy").tap();
	await expect(screen.getByText("No files yet")).toBeVisible();
});
