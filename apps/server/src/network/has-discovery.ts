import { createSocket } from "node:dgram";
import { Data, Effect } from "effect";
import { DiscoveryConfig } from "../config";

class NoAnswer extends Data.TaggedError("NoAnswer")<{
	readonly cause?: unknown;
}> {}

const BINDING_REQUEST = Buffer.from("000100002112a442", "hex");

const ask = (address: string) =>
	Effect.callback<void, NoAnswer>((resume) => {
		const [host = "", port] = address.split(":");
		const transaction = crypto.getRandomValues(new Uint8Array(12));
		const socket = createSocket("udp4");
		socket.on("message", () => resume(Effect.void));
		socket.on("error", (cause) => resume(new NoAnswer({ cause })));
		socket.send(
			Buffer.concat([BINDING_REQUEST, transaction]),
			Number(port),
			host,
		);
		return Effect.sync(() => socket.close());
	}).pipe(
		Effect.timeoutOrElse({
			duration: "1 second",
			orElse: () => new NoAnswer({}),
		}),
		Effect.retry({ times: 2 }),
		Effect.isSuccess,
	);

export const hasDiscovery = Effect.fn("hasDiscovery")(function* () {
	const addresses = yield* DiscoveryConfig.pipe(Effect.orDie);
	const answered = yield* Effect.forEach(addresses, ask, {
		concurrency: "unbounded",
	});
	return answered.includes(true);
});
