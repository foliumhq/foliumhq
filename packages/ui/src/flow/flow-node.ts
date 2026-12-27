import { Schema } from "effect";

export const FlowNode = Schema.Struct({
	id: Schema.String,
	x: Schema.Number,
	y: Schema.Number,
	width: Schema.Number,
	height: Schema.Number,
});
export type FlowNode = typeof FlowNode.Type;
