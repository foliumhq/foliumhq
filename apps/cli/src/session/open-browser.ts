import { Effect } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const openers: Partial<Record<NodeJS.Platform, string>> = {
	darwin: "open",
	win32: "explorer",
};

export const openBrowser = Effect.fn("openBrowser")(function* (url: string) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const opener = openers[process.platform] ?? "xdg-open";
	yield* Effect.gen(function* () {
		const browser = yield* spawner.spawn(
			ChildProcess.make(opener, [url], {
				stdin: "ignore",
				stdout: "ignore",
				stderr: "ignore",
			}),
		);
		return yield* browser.unref;
	}).pipe(Effect.scoped, Effect.ignore);
});
