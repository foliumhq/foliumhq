import { test } from "bun:test";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { Workspace } from "./workspace";

function draft(name: string) {
	return {
		id: crypto.randomUUID(),
		version: crypto.randomUUID(),
		name,
		staged: { image: "nginx:alpine", port: 80, serverId: null },
		desired: null,
		actual: null,
		activeServerId: null,
		position: null,
	};
}

test("only changes to the edited service invalidate its open draft", () =>
	Effect.gen(function* () {
		const store = draft("store");
		const docs = draft("docs");
		const props = {
			services: [store, docs],
			waiting: false,
			projectId: crypto.randomUUID(),
			servers: [],
		};
		const play = yield* HtmlPlay.make(Workspace, props);
		yield* play.click(HtmlLocator.role("button", { name: "Edit store" }));
		const stage = HtmlLocator.role("button", { name: "Stage changes" });
		play.root.setProps({ ...props, services: [store] });
		yield* play.expect(stage).toExist();
		yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
		play.root.setProps({
			...props,
			services: [{ ...store, version: crypto.randomUUID() }],
		});
		yield* play.expect(stage).toHaveAttribute("disabled", "");
		yield* play.expect(HtmlLocator.role("alert")).toExist();
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
