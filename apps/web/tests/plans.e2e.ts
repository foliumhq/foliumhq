import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("someone whose plan is full upgrades, connects a server and sees the plan", async ({
	app,
	screen,
}) => {
	await app.open("/o/acme");
	await screen.getByRole("button", /3 servers/).tap();
	await expect(screen.getByRole("button", /DigitalOcean/)).toBeHidden();
	await screen.getByRole("button", /^Pro/).tap();
	await screen.getByRole("button", /DigitalOcean/).tap();
	await expect(screen.getByRole("textbox", "Rename fra-4")).toBeVisible();
	await screen.getByRole("button", "Close").tap();

	await screen.getByRole("button", "Acme").tap();
	await screen.getByRole("button", "Plan").tap();
	const plan = screen.getByRole("dialog", "Plan");
	await expect(plan.getByRole("button", /^Hobby/)).toBeVisible();
	await expect(plan.getByRole("button", /^Pro/)).toBeHidden();
});
