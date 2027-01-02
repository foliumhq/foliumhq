import { test } from "bun:test";
import { Effect, Layer } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { Folium } from "#api/services/folium";
import { AppRoute } from "#routes";
import { ProjectCanvas } from "./project-canvas";

const TestLayer = Folium.layerDemo.pipe(
	Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/p/website" })),
	Layer.provideMerge(AtomRegistry.layer),
	Layer.provideMerge(TestHost.layer()),
	Layer.provideMerge(TestClock.layer()),
);

const button = (name: RegExp) => HtmlLocator.role("button", { name });

test("a repo builds without a server, then deploys once one connects", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectCanvas, {
			projectId: "website",
			stage: "open",
			deployRequests: 0,
			canCollapse: true,
		});

		yield* TestClock.adjust("1 second");
		yield* play.click(button(/foliumhq\/foliumhq/));
		yield* TestClock.adjust("10 seconds");
		yield* play.expect(button(/site.*Waiting for a server/)).toExist();
		yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent();

		yield* play.click(button(/Vultr/));
		yield* TestClock.adjust("20 seconds");
		yield* play.expect(button(/site.*website\.folium\.run/)).toExist();
		yield* play.expect(button(/Vultr/)).toBeAbsent();

		yield* play.click(button(/^Redeploy$/));
		yield* play.expect(button(/^site.*Building/)).toExist();
		yield* play.click(button(/^Cancel$/));
		yield* play.expect(button(/^site.*Live/)).toExist();
		yield* play.click(button(/^Redeploy$/));
		yield* play.click(button(/1 server/));
		yield* TestClock.adjust("10 seconds");
		yield* play
			.expect(HtmlLocator.role("dialog", { name: "Servers" }))
			.toExist();
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));

test("a database opens in the drawer without variables", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectCanvas, {
			projectId: "storefront",
			stage: "open",
			deployRequests: 0,
			canCollapse: true,
		});

		yield* TestClock.adjust("1 second");
		yield* play.click(button(/postgres.*Live/));
		yield* play
			.expect(HtmlLocator.role("tab", { name: "Deployments" }))
			.toExist();
		yield* play
			.expect(HtmlLocator.role("tab", { name: "Variables" }))
			.toBeAbsent();
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));

test("a second Redis keeps its panel open once it is live", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectCanvas, {
			projectId: "storefront",
			stage: "open",
			deployRequests: 0,
			canCollapse: true,
		});

		yield* TestClock.adjust("1 second");
		yield* play.click(HtmlLocator.role("combobox"));
		yield* play.type(HtmlLocator.role("combobox"), "redis");
		yield* play.click(HtmlLocator.role("option", { name: "Redis" }));
		yield* TestClock.adjust("20 seconds");
		yield* play.expect(button(/^redis-2.*Live/)).toExist();
		yield* play
			.expect(HtmlLocator.role("region", { name: "redis-2" }))
			.toExist();
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));

test("a variable can't be saved under a name another one has", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectCanvas, {
			projectId: "storefront",
			stage: "open",
			deployRequests: 0,
			canCollapse: true,
		});

		yield* TestClock.adjust("1 second");
		yield* play.click(button(/api.*Live/));
		yield* play.click(HtmlLocator.role("tab", { name: "Variables" }));
		yield* TestClock.adjust("1 second");
		yield* play.type(
			HtmlLocator.role("textbox", { name: "Name" }),
			"LOG_LEVEL",
		);
		yield* play
			.expect(HtmlLocator.role("alert"))
			.toHaveText("LOG_LEVEL already exists");
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));
