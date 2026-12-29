import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("a first deploy goes from a repo to a live site with its own domain", async ({
	app,
	screen,
}) => {
	await app.open("/app");
	await screen.getByRole("button", /foliumhq\/foliumhq/).tap();
	await screen.getByRole("button", /Vultr/).tap();
	await expect(
		screen.getByRole("button", /^site Live website\.folium\.run/),
	).toBeVisible({ timeout: 30_000 });

	await screen.getByRole("button", /^site Live/).tap();
	await screen.getByRole("button", "Add your domain").tap();
	await screen.getByRole("textbox", "Domain").fill("example.com");
	await screen.getByRole("button", "Add").tap();
	await screen.getByRole("button", "Connect Cloudflare").tap();
	await expect(
		screen.getByRole("button", /^site Live example\.com/),
	).toBeVisible({ timeout: 20_000 });
});

test("a visitor opens the workspace, redeploys a service and goes back", async ({
	app,
	screen,
}) => {
	await app.open("/");
	await screen.getByRole("link", "Open workspace").first().tap();
	await expect(screen.getByRole("button", "Back to site")).toBeVisible();

	await screen.getByRole("button", /^api Live/).tap();
	await screen.getByRole("button", "Redeploy").tap();
	await expect(screen.getByRole("button", /^api Building/)).toBeVisible();
	await expect(screen.getByRole("button", /^api Live/)).toBeVisible({
		timeout: 30_000,
	});

	await screen.getByRole("button", "Back to site").tap();
	await expect(screen.getByRole("button", "Open workspace")).toBeVisible();
});

test("saved variables redeploy the app and are there next time", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^api Live/).tap();
	await screen.getByRole("button", "Variables").tap();
	await screen
		.getByRole("textbox", "Variables")
		.fill("DATABASE_URL=postgres://db/store\nLOG_LEVEL=info");
	await screen.getByRole("button", "Save and redeploy").tap();
	await expect(screen.getByRole("button", /^api Building/)).toBeVisible();

	await screen.getByRole("button", "Variables").tap();
	await expect(screen.getByRole("textbox", "Variables")).toHaveValue(
		"DATABASE_URL=postgres://db/store\nLOG_LEVEL=info",
	);
});

test("connecting a database writes a reference the person can see and change", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^web Live/).tap();
	await screen.getByRole("button", "Connect postgres").tap();
	await expect(screen.getByRole("button", /^web Building/)).toBeVisible();
	await expect(
		screen.getByRole("button", "Connect postgres"),
	).not.toBeVisible();

	await screen.getByRole("button", "Variables").tap();
	const variables = screen.getByRole("textbox", "Variables");
	const connected = `DATABASE_URL=\${{postgres.DATABASE_URL}}`;
	await expect(variables).toHaveValue(connected);
	await variables.fill(`${connected}\nCACHE=\${{red`);
	await screen.getByRole("button", "redis REDIS_URL").tap();
	await expect(variables).toHaveValue(
		`${connected}\nCACHE=\${{redis.REDIS_URL}}`,
	);
	await screen.getByRole("button", "Save and redeploy").tap();
	await expect(variables).not.toBeVisible();
});
