import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("someone moves between projects, then creates, renames and deletes one", async ({
	app,
	screen,
}) => {
	await app.open("/o/acme");
	await screen.getByRole("link", /Storefront/).tap();
	await screen.getByRole("button", "Storefront").tap();
	await screen.getByRole("link", /Analytics/).tap();
	await expect(screen.getByRole("button", /^ingest Failed/)).toBeVisible();

	await screen.getByRole("button", "Analytics").tap();
	await screen.getByRole("link", "New project").tap();
	await screen.getByRole("button", /foliumhq\/docs/).tap();
	await expect(screen.getByRole("button", /^site Building/)).toBeVisible();

	await screen.getByRole("button", "docs").tap();
	await screen.getByRole("button", "Rename docs").tap();
	await screen.getByRole("textbox", "Project name").fill("Handbook");
	await screen.getByRole("textbox", "Project name").press("Enter");
	await screen.getByRole("button", "Handbook").tap();
	await screen.getByRole("button", "Delete Handbook").tap();
	await screen.getByRole("button", "Delete").tap();
	await expect(screen.getByRole("heading", "Projects")).toBeVisible();
	await expect(screen.getByRole("link", /Handbook/)).toBeHidden();
});
