import { Effect, Option, Schema } from "effect";
import { Command, Renderer } from "effect/ui";
import { FIT_DURATION_IN_MS, Flow } from "./attach-flow";

export const FitFlow = Command.make(
	"FitFlow",
	{ args: { ref: Renderer.Ref } },
	({ ref }) =>
		Effect.map(
			Renderer.Refs.use((refs) => refs.lookup<Element>(ref)),
			(pane) => {
				if (Option.isSome(pane)) Flow.get(pane.value)?.fit(FIT_DURATION_IN_MS);
			},
		),
);

export const ZoomFlow = Command.make(
	"ZoomFlow",
	{ args: { ref: Renderer.Ref, factor: Schema.Number } },
	({ ref, factor }) =>
		Effect.map(
			Renderer.Refs.use((refs) => refs.lookup<Element>(ref)),
			(pane) => {
				if (Option.isSome(pane)) Flow.get(pane.value)?.zoomBy(factor);
			},
		),
);
