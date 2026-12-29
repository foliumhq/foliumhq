import { Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { Command } from "effect/ui";

class ApprovalFailed extends Schema.TaggedError<
	ApprovalFailed,
	{ readonly brand: unique symbol }
>()("ApprovalFailed", {}) {}

export class ApproveDevice extends Command.Service<ApproveDevice>()(
	"session/ApproveDevice",
	{ args: { userCode: Schema.String }, error: ApprovalFailed },
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = (yield* HttpClient.HttpClient).pipe(
				HttpClient.filterStatusOk,
			);
			return ({ userCode }) =>
				client
					.get("/api/auth/device", { urlParams: { user_code: userCode } })
					.pipe(
						Effect.andThen(
							HttpClientRequest.post("/api/auth/device/approve").pipe(
								HttpClientRequest.bodyJsonUnsafe({ userCode }),
								client.execute,
							),
						),
						Effect.mapError(() => new ApprovalFailed()),
						Effect.asVoid,
					);
		}),
	);
}
