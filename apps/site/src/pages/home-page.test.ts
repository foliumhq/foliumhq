import { expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import { HomePage, HomePageMessage } from "./home-page";

const rect = {
	x: 90,
	y: 450,
	top: 450,
	left: 90,
	right: 1190,
	bottom: 976,
	width: 1100,
	height: 526,
};

test("the workspace lifts from its slot, opens, reverses and gives focus back", () =>
	Effect.gen(function* () {
		const story = yield* Story.make(HomePage, {});

		story
			.send(HomePageMessage.RequestedWorkspace({ opener: "header" }))
			.resolve(HtmlCommand.Measure, Option.some(rect));
		expect(story.model.stage).toBe("lifted");

		story.resolve(HtmlCommand.WaitForPaint, undefined);
		expect(story.model.stage).toBe("opening");

		story
			.resolve(HtmlCommand.WaitForAnimations, { found: true })
			.send(HomePageMessage.RequestedSite())
			.resolve(HtmlCommand.Measure, Option.some(rect));
		expect(story.model.stage).toBe("closing");

		story.resolve(HtmlCommand.WaitForAnimations, { found: true });
		expect(story.model.stage).toBe("preview");
		story.resolve(HtmlCommand.Focus, { found: true });
	}).pipe(Effect.scoped, Effect.runPromise));
