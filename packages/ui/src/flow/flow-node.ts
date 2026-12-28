import { Schema } from "effect";

export const FlowNode = Schema.Struct({
	id: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
});
export type FlowNode = typeof FlowNode.Type;
