import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("someone starts an organization, invites a person and deletes it", async ({
	app,
	screen,
}) => {
	await app.open("/o/acme");
	await screen.getByRole("button", "Acme").tap();
	await screen.getByRole("button", "Members").tap();
	await screen.getByRole("combobox", "Role of Ana").selectOption("Owner");
	await screen.getByRole("button", "Invite someone").tap();
	await expect(screen.getByRole("button", "Copy the link")).toBeVisible();
	await screen.getByRole("button", "Cancel invite").tap();
	await expect(screen.getByRole("button", "Copy the link")).toBeHidden();
	await screen.getByRole("button", "Leave Acme").tap();
	await screen
		.getByRole("dialog", "Leave Acme?")
		.getByRole("button", "Leave")
		.tap();
	await expect(screen.getByRole("button", "Acme")).toBeHidden();

	await app.open("/o/folium");
	await screen.getByRole("button", "Folium").tap();
	await screen.getByRole("button", "New organization").tap();
	await screen.getByRole("textbox", "Organization name").fill("Side projects");
	await screen.getByRole("button", "Create").tap();
	await expect(screen.getByRole("link", "Deploy a repo")).toBeVisible();

	await screen.getByRole("button", "Side projects").tap();
	await screen.getByRole("button", "Rename Side projects").tap();
	await screen.getByRole("textbox", "Organization name").fill("Lab");
	await screen.getByRole("textbox", "Organization name").press("Enter");
	await screen.getByRole("button", "Lab").tap();
	await screen.getByRole("button", "Delete Lab").tap();
	await screen
		.getByRole("dialog", "Delete Lab?")
		.getByRole("button", "Delete")
		.tap();
	await expect(screen.getByRole("button", "Lab")).toBeHidden();
});

test("an invited person joins and lands in the organization", async ({
	app,
	screen,
}) => {
	await app.open("/invite/northwind");
	await screen.getByRole("button", "Join").tap();
	await screen.getByRole("button", "Northwind").tap();
	await expect(screen.getByRole("link", "Acme")).toBeVisible();
	await expect(screen.getByRole("button", "Delete Northwind")).toBeHidden();
	await screen.getByRole("link", "Acme").tap();
	await screen.getByRole("link", /Storefront/).tap();
	await expect(screen.getByRole("button", /^web Live/)).toBeVisible();

	await app.open("/app");
	await expect(screen.getByRole("button", "Acme")).toBeVisible();
});
