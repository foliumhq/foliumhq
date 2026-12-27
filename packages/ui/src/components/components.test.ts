import { expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html, HtmlServer } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { Server, Workflow } from "lucide";
import { Button } from "./button";
import { ToggleGroup } from "./toggle-group";

const Message = UiSchema.TaggedEnum({
	PressedSave: {},
	SelectedView: { view: Schema.Literals(["services", "servers"]) },
});

const Toolbar = Html.component({
	name: "Toolbar",
	model: Schema.Struct({
		view: Schema.Literals(["services", "servers"]),
		selections: Schema.Number,
		saves: Schema.Number,
	}),
	message: Message,
}).make({
	init: () => ({ view: "services" as const, selections: 0, saves: 0 }),
	update: {
		PressedSave: ($) => $.evolve({ saves: (saves) => saves + 1 }),
		SelectedView: ($, { view }) =>
			$.evolve({ view, selections: (selections) => selections + 1 }),
	},
	view: (h, { view, selections, saves }) =>
		h.div(
			ToggleGroup(h, {
				key: "view",
				label: "View",
				variant: "segmented",
				value: view,
				options: [
					{ value: "services", label: "Services", icon: Workflow },
					{ value: "servers", label: "Servers", icon: Server },
				],
				onSelect: (view) => Message.SelectedView({ view }),
			}),
			Button(h, {
				variant: "outline",
				class: "px-2",
				onPress: Message.PressedSave(),
			}).children("Save"),
			h.output(`${view} ${selections} ${saves}`),
		),
});

test("a caller's class replaces the variant's", async () => {
	const { html } = await Effect.runPromise(
		HtmlServer.renderToHtml(Toolbar, {}),
	);
	const [, button = ""] = html.match(/<button class="([^"]*)"[^>]*>Save/) ?? [];

	expect(button).toContain("px-2");
	expect(button).not.toContain("px-4");
});

test("a toggle group reports the pressed option, even when it is already on", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(Toolbar, {});
		const servers = HtmlLocator.role("button", { name: "Servers" });

		yield* play.click(servers);
		yield* play.expect(servers).toHaveAttribute("aria-pressed", "true");
		yield* play.click(servers);
		yield* play.click("Save");
		yield* play.expect(HtmlLocator.role("status")).toHaveText("servers 2 1");
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
