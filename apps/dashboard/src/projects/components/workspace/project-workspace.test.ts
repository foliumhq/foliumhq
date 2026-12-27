import { expect, test } from "bun:test";
import { AttachFlow, FlowEvent } from "@foliumhq/ui/flow/attach-flow";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { HtmlMount } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { demoRollout } from "#deployments/services/demo-rollout";
import { Deployments } from "#deployments/services/deployments";
import { demoProject } from "../../services/demo-project";
import { Projects } from "../../services/projects";
import { ProjectWorkspace, ProjectWorkspaceEvents } from "./project-workspace";

const props = {
	projectId: "storefront",
	stage: "open" as const,
	rolloutRequests: 0,
};
const button = (name: string) => HtmlLocator.role("button", { name });
const status = HtmlLocator.role("status");

const TestLayer = Layer.mergeAll(
	Projects.layerMemory([demoProject]),
	Deployments.layerMemory([demoRollout]),
).pipe(
	Layer.provideMerge(TestHost.layer()),
	Layer.provideMerge(TestClock.layer()),
);

test("a deploy runs, pauses, resumes and stops", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectWorkspace, props);

		yield* play.click("Simulate deploy");
		yield* play.expect(status).toHaveText("Building API");
		yield* TestClock.adjust("1550 millis");
		yield* play.expect(status).toHaveText("Deploying to app-1");
		yield* play
			.expect(button("Servers"))
			.toHaveAttribute("aria-pressed", "true");

		yield* play.click("Pause");
		yield* TestClock.adjust("1 minute");
		yield* play.expect(status).toHaveText("Deploying to app-1");

		yield* play.click("Resume");
		yield* TestClock.adjust("1 second");
		yield* play.expect(status).toHaveText("Checking app-1");

		yield* play.click("Stop");
		yield* play.expect(button("Simulate deploy")).toExist();
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));

test("Escape closes the inspector first, then asks to leave the workspace", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectWorkspace, props);
		const inspector = HtmlLocator.role("complementary", {
			name: "Service details",
		});

		yield* play.click("Keep 14 days of backups");
		yield* play.expect(inspector).toExist();
		yield* play.press("Escape");
		yield* play.expect(inspector).toBeAbsent();
		expect(play.root.emitted).toEqual([]);

		yield* play.press("Escape");
		expect(play.root.emitted).toEqual([
			ProjectWorkspaceEvents.RequestedCollapse(),
		]);
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));

test("an unknown project shows a notice", () =>
	Effect.gen(function* () {
		const play = yield* HtmlPlay.make(ProjectWorkspace, {
			...props,
			projectId: "missing",
		});

		yield* play
			.expect(HtmlLocator.role("alert"))
			.toHaveText("Couldn’t load this project.");
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));

test("a dropped card is saved to the project", () =>
	Effect.gen(function* () {
		const projects = yield* Projects;
		const play = yield* HtmlPlay.make(ProjectWorkspace, props);

		yield* play.mounted(HtmlMount.Size, { width: 1100, height: 410 });
		yield* play.mounted(
			AttachFlow,
			FlowEvent.Dropped({ id: "redis@app-2", x: 179, y: 378 }),
		);

		const project = yield* projects.get("storefront");
		expect(project.services.find(({ id }) => id === "redis")?.position).toEqual(
			{ column: 0.5, row: 2 },
		);
	}).pipe(Effect.scoped, Effect.provide(TestLayer), Effect.runPromise));
