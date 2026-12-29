import { Effect, type Layer, type Stream } from "effect";
import { type Rpc, type RpcGroup, RpcSchema } from "effect/rpc";
import type { Handler as ActionHandler } from "./action";
import {
	type DatabaseError,
	Live,
	type Reader,
	type Scheduler,
	type Writer,
} from "./live";

type Provided<R extends Rpc.Any> = Rpc.ExtractProvides<R, R["_tag"]>;

type Handler<R extends Rpc.Any> =
	Rpc.Success<R> extends Stream.Stream<infer A, infer E, infer _>
		? (
				payload: Rpc.Payload<R>,
			) => Effect.Effect<A, E | DatabaseError, Reader | Provided<R>>
		: (
				payload: Rpc.Payload<R>,
			) => Effect.Effect<
				Rpc.Success<R>,
				Rpc.Error<R> | DatabaseError,
				Reader | Writer | Scheduler | ActionHandler<string> | Provided<R>
			>;

type Handlers<R extends Rpc.Any> = {
	readonly [Current in R as Current["_tag"]]: Handler<Current>;
};

type ScheduledActions<H> = {
	readonly [Tag in keyof H]: H[Tag] extends (
		...args: never
	) => Effect.Effect<infer _A, infer _E, infer R>
		? Extract<R, ActionHandler<string>>
		: never;
}[keyof H];

export const toLayer =
	<R extends Rpc.Any>(group: RpcGroup.RpcGroup<R>) =>
	<H extends Handlers<R>>(
		handlers: H,
	): Layer.Layer<Rpc.ToHandler<R>, never, Live | ScheduledActions<H>> => {
		const build = Effect.map(Live, (live) => {
			const entries = [...group.requests].map(([tag, rpc]) => {
				const { successSchema } = rpc as unknown as Rpc.AnyWithProps;
				const isQuery = RpcSchema.isStreamSchema(successSchema);
				const handler = (handlers as Handlers<R>)[
					tag as R["_tag"]
				] as Handler<R>;
				const run = (payload: Rpc.Payload<R>) =>
					isQuery
						? live.query(handler(payload))
						: live.mutation(handler(payload));
				return [tag, run];
			});
			return Object.fromEntries(entries) as RpcGroup.HandlersFrom<R>;
		});
		return group.toLayer(build) as Layer.Layer<Rpc.ToHandler<R>, never, Live>;
	};
