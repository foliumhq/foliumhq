import { Context, type Schema } from "effect";
import { Rpc, type RpcMiddleware } from "effect/rpc";

type Options<
	Payload extends Schema.Struct.Fields,
	Success extends Schema.Top,
	Error extends Schema.Top,
> = {
	readonly payload: Payload;
	readonly success: Success;
	readonly error?: Error;
};

export const IsLive = Context.Reference<boolean>("live/IsLive", {
	defaultValue: () => false,
});

export const query = <
	const Tag extends string,
	Payload extends Schema.Struct.Fields,
	Success extends Schema.Top,
	Error extends Schema.Top = Schema.Never,
>(
	tag: Tag,
	options: Options<Payload, Success, Error>,
) => Rpc.make(tag, { ...options, stream: true }).annotate(IsLive, true);

export const mutation = <
	const Tag extends string,
	Payload extends Schema.Struct.Fields,
	Success extends Schema.Top,
	Error extends Schema.Top = Schema.Never,
>(
	tag: Tag,
	options: Options<Payload, Success, Error>,
) => Rpc.make(tag, options);

export const withMiddleware = <Middleware extends RpcMiddleware.AnyService>(
	middleware: Middleware,
) => ({
	query: <
		const Tag extends string,
		Payload extends Schema.Struct.Fields,
		Success extends Schema.Top,
		Error extends Schema.Top = Schema.Never,
	>(
		tag: Tag,
		options: Options<Payload, Success, Error>,
	) => query(tag, options).middleware(middleware),
	mutation: <
		const Tag extends string,
		Payload extends Schema.Struct.Fields,
		Success extends Schema.Top,
		Error extends Schema.Top = Schema.Never,
	>(
		tag: Tag,
		options: Options<Payload, Success, Error>,
	) => mutation(tag, options).middleware(middleware),
});
