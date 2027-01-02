import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { getCutOff } from "./get-cut-off";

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

	await screen.getByRole("tab", "Domains").tap();
	await screen.getByRole("textbox", "Domain").fill("example.com");
	await screen.getByRole("button", "Add domain").tap();
	await screen.getByRole("button", "Connect Cloudflare").tap();
	await expect(
		screen.getByRole("button", /^site Live example\.com/),
	).toBeVisible({ timeout: 20_000 });
});

test("an app goes private when its free address is removed", async ({
	app,
	screen,
}) => {
	await app.open("/app");
	await screen.getByRole("button", /foliumhq\/foliumhq/).tap();
	await screen.getByRole("button", /Vultr/).tap();
	await expect(
		screen.getByRole("button", /^site Live website\.folium\.run/),
	).toBeVisible({ timeout: 30_000 });

	await screen.getByRole("tab", "Domains").tap();
	await screen.getByRole("button", /^website\.folium\.run/).tap();
	await screen.getByRole("button", "Remove").tap();
	await screen
		.getByRole("dialog", "Remove website.folium.run?")
		.getByRole("button", "Remove")
		.tap();
	await expect(screen.getByRole("button", /^site Live Private/)).toBeVisible();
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

test("logs follow the live app while a new deployment builds", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^web Live/).tap();
	const deployments = screen.getByRole("group", "Deployments");
	const log = screen.getByRole("list", "Log");
	await deployments.getByRole("button", /Try the new cart/).tap();
	await expect(log).toContainText("bun run build");

	await screen.getByRole("button", "Redeploy").tap();
	await expect(log).toContainText("Found a Bun app");
	await expect(log).not.toContainText("GET /cart");
	await screen.getByRole("tab", "Logs").tap();
	await expect(log).toContainText("GET /cart 200");
	await expect(log).not.toContainText("Found a Bun app");
	await expect(screen.getByRole("button", /^web Live/)).toBeVisible({
		timeout: 30_000,
	});
	await expect(log).toContainText("Checking GET /");
});

test("everything in a service's panel can be reached", async ({
	app,
	screen,
	browser,
}) => {
	for (const { path, service } of [
		{ path: "/p/storefront", service: /^web Live/ },
		{ path: "/p/analytics", service: /^customer-lifetime-value\S* Live/ },
	]) {
		await app.open(path);
		await screen.getByRole("button", service).tap();
		for (const { tab, text } of [
			{ tab: "Deployments", text: "GET /cart 200" },
			{ tab: "Logs", text: "GET /cart 200" },
			{ tab: "Variables", text: "New variable" },
			{ tab: "Domains", text: "example.com" },
			{ tab: "Ports", text: "New port" },
			{ tab: "Settings", text: "Delete" },
		]) {
			await screen.getByRole("tab", tab).tap();
			await expect(screen.getByRole("tabpanel", tab)).toContainText(text);
			await expect.poll(() => getCutOff(browser)).toEqual([]);
		}
	}
});

test("a failed deployment and an empty project can be copied for an agent", async ({
	app,
	screen,
	browser,
}) => {
	await app.open("/p/analytics");
	await screen.getByRole("button", /^ingest Failed/).tap();
	await expect(screen.getByRole("alert")).toHaveText(
		"It stopped before opening port 8080",
	);
	await expect.poll(() => getCutOff(browser)).toEqual([]);
	await screen.getByRole("button", "Copy for your agent to fix").tap();
	await expect(screen.getByRole("button", "Copied")).toBeVisible();

	await app.open("/p/website");
	await screen.getByRole("button", /^Deploy with the CLI/).tap();
	await expect(
		screen.getByRole("button", "Deploy with the CLI Copied"),
	).toBeVisible();
	await expect.poll(() => getCutOff(browser)).toEqual([]);
});

test("a public port opens at an address and closes again", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^worker Live/).tap();
	await screen.getByRole("tab", "Ports").tap();
	await screen.getByRole("spinbutton").fill("25565");
	await screen.getByRole("button", "Open port").tap();
	await expect(
		screen.getByRole("button", "Copy relay.folium.run:20417"),
	).toBeVisible();
	await screen.getByRole("button", "Close port").tap();
	await expect(screen.getByRole("button", "Open port")).toBeVisible();
});

test("a renamed server keeps its new name everywhere", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", "3 servers").tap();
	await screen.getByRole("textbox", "Rename app-1").fill("tokyo");
	await screen.getByRole("button", "Close").tap();
	await expect(screen.getByRole("button", "Servers for web")).toContainText(
		"tokyo",
	);
});

test("saved variables redeploy the app and are there next time", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^api Live/).tap();
	await screen.getByRole("tab", "Variables").tap();
	await screen.getByRole("textbox", "Name").fill("STRIPE_KEY");
	await screen.getByRole("textbox", "Value").fill("sk_test_51N");
	await screen.getByRole("button", "Save and redeploy").tap();
	await expect(screen.getByRole("button", /^api Building/)).toBeVisible();

	await screen.getByRole("tab", "Deployments").tap();
	await screen.getByRole("tab", "Variables").tap();
	await screen.getByRole("button", "STRIPE_KEY").tap();
	await expect(screen.getByRole("textbox", "Value")).toHaveValue("sk_test_51N");
});

test("a variable the code reads is suggested until it has a value", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^api Live/).tap();
	await screen.getByRole("tab", "Variables").tap();
	const suggestions = screen.getByRole("group", "Found in your code");
	await suggestions.getByRole("button", "STRIPE_SECRET_KEY").tap();
	await expect(screen.getByRole("textbox", "Name")).toHaveValue(
		"STRIPE_SECRET_KEY",
	);
	await expect(screen.getByRole("link", ".env.example:4")).toBeVisible();
	await screen.getByRole("textbox", "Value").fill("sk_test_51N");
	await screen.getByRole("button", "Save and redeploy").tap();
	await expect(
		suggestions.getByRole("button", "STRIPE_SECRET_KEY"),
	).toBeHidden();
	await expect(
		screen
			.getByRole("group", "Variables")
			.getByRole("button", "STRIPE_SECRET_KEY"),
	).toBeVisible();
});

test("a deleted database and a deleted server come back", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^redis Live/).tap();
	await screen.getByRole("tab", "Settings").tap();
	await screen.getByRole("button", "Delete redis").tap();
	await screen
		.getByRole("dialog", "Delete redis?")
		.getByRole("button", "Delete")
		.tap();
	await expect(screen.getByRole("button", /^redis/)).toBeHidden();

	await screen.getByRole("combobox", "Add a service or paste an image").tap();
	await screen.getByRole("button", "Restore redis").tap();
	await expect(screen.getByRole("button", /^redis Live/)).toBeVisible({
		timeout: 30_000,
	});

	await screen.getByRole("button", "3 servers").tap();
	await screen.getByRole("button", "Delete app-1").tap();
	await screen
		.getByRole("dialog", "Delete app-1?")
		.getByRole("button", "Delete")
		.tap();
	await screen.getByRole("button", "Restore app-1").tap();
	await screen.getByRole("button", "Close").tap();
	await expect(screen.getByRole("button", /^postgres Live/)).toBeVisible({
		timeout: 30_000,
	});
});

test("a repo, a database and a pasted image join the open project", async ({
	app,
	screen,
}) => {
	await app.open("/p/blog");
	const add = screen.getByRole("combobox", "Add a service or paste an image");
	await add.tap();
	await screen.getByRole("option", "Database").tap();
	await screen.getByRole("option", "Redis").tap();
	await expect(screen.getByRole("button", /^redis/)).toBeVisible();

	await add.fill("ghcr.io/acme/worker:2");
	await add.press("Enter");
	await expect(screen.getByRole("button", /^worker/)).toBeVisible();

	await add.tap();
	await screen.getByRole("option", "Repo").tap();
	await expect(
		screen.getByRole("button", /^Deploy with the CLI/),
	).toBeVisible();
	await screen.getByRole("combobox", "Find a repo").fill("docs");
	await screen.getByRole("option", "foliumhq/docs").tap();
	await expect(screen.getByRole("status")).toContainText(
		"Reading foliumhq/docs",
	);
	await expect(screen.getByRole("button", /^site/)).toBeVisible();
	await expect(screen.getByRole("button", "Blog")).toBeVisible();
});

test("a typed reference to another service is completed", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^web Live/).tap();
	await screen.getByRole("tab", "Variables").tap();
	const value = screen.getByRole("textbox", "Value");
	await screen.getByRole("textbox", "Name").fill("REDIS_URL");
	await value.tap();
	await expect(screen.getByRole("option").first()).toHaveText(
		"redis REDIS_URL",
	);
	await value.fill(`http://\${{api.host`);
	await value.press("Enter");
	await expect(value).toHaveValue(`http://\${{api.PRIVATE_HOST}}`);
	await expect(screen.getByRole("option").first()).not.toBeVisible();
	await screen.getByRole("button", "Save and redeploy").tap();
	await expect(screen.getByRole("button", "REDIS_URL")).toBeVisible();
});

test("someone makes a database public, limits its IPs and makes it private again", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^postgres Live/).tap();
	const access = screen.getByRole("switch", "Public access");
	await access.tap();
	await expect(
		screen.getByRole("button", /^postgres Live Postgres 16.4 · Public/),
	).toBeVisible();
	await screen.getByRole("button", "Show password").tap();
	await expect(screen.getByRole("button", "Hide password")).toBeVisible();

	const ip = screen.getByRole("textbox", "Add an IP");
	await ip.fill("203.0.113.7");
	await ip.press("Enter");
	await ip.fill("198.51.100.0/24");
	await ip.press("Enter");
	await screen.getByRole("button", "Remove 203.0.113.7").tap();
	await expect(
		screen.getByRole("button", "Remove 198.51.100.0/24"),
	).toBeVisible();
	await expect(screen.getByRole("button", "Remove 203.0.113.7")).toBeHidden();

	await access.tap();
	await screen
		.getByRole("dialog", "Turn off public access?")
		.getByRole("button", "Turn off")
		.tap();
	await expect(screen.getByRole("button", "New login")).toBeHidden();
});

test("someone queries a database, opens it in full and gives it a user", async ({
	app,
	screen,
}) => {
	await app.open("/p/storefront");
	await screen.getByRole("button", /^postgres Live/).tap();
	await screen.getByRole("tab", "Query").tap();
	const editor = screen.getByRole("textbox", "Query");
	const results = screen.getByRole("region", "Results");
	await editor.fill(
		"select * from products;\nselect email from orders limit 3",
	);
	await editor.press("Shift+Home");
	await screen.getByRole("button", "Run").tap();
	await expect(results).toContainText("ana@example.com");

	await screen.getByRole("link", "Open full page").tap();
	await expect(editor).toContainText("select email from orders limit 3");
	await screen.getByRole("button", "products").tap();
	await expect(results).toContainText("Enamel mug");
	await expect(editor).toContainText("select * from products limit 100");

	await screen.getByRole("button", "Extensions").tap();
	await screen.getByRole("button", "Install citext").tap();
	await expect(screen.getByRole("button", "Remove citext")).toBeVisible();

	await screen.getByRole("button", "Users").tap();
	await screen.getByRole("textbox", "Name").fill("reports");
	await screen.getByRole("button", "Add user").tap();
	await expect(
		screen.getByRole("button", /^Copy postgresql:\/\/reports/),
	).toBeVisible();
	await screen.getByRole("button", "Remove").tap();
	await expect(screen.getByRole("button", "Add user")).toBeVisible();
});
