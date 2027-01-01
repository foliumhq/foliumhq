import {
	adoptUserNodes,
	getInternalNodesBounds,
	getNodesInside,
	getViewportForBounds,
	infiniteExtent,
	type NodeBase,
	type NodeLookup,
	PanOnScrollMode,
	type PanZoomInstance,
	panBy,
	XYDrag,
	type XYDragInstance,
	XYPanZoom,
} from "@xyflow/system";
import { Effect, Equal, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { FlowNode } from "./flow-node";

export const FlowArgs = Schema.Struct({
	nodes: Schema.Array(FlowNode),
	layout: Schema.String,
	interaction: Schema.Literals(["locked", "drag", "full"]),
	isDraggable: Schema.Boolean,
	bottomInset: Schema.Finite,
});
export type FlowArgs = typeof FlowArgs.Type;

export const FlowEvent = UiSchema.TaggedEnum({
	Dragged: { id: Schema.String, x: Schema.Finite, y: Schema.Finite },
	Dropped: { id: Schema.String, x: Schema.Finite, y: Schema.Finite },
});
export type FlowEvent = typeof FlowEvent.Type;

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2;
const MAX_FIT_ZOOM = 1.1;
export const FIT_DURATION_IN_MS = 740;
const ZOOM_DURATION_IN_MS = 180;
const DRAG_THRESHOLD = 4;

const easeOut = (t: number) => 1 - (1 - t) ** 4;

export class Flow {
	private static readonly flows = new WeakMap<Element, Flow>();

	static readonly get = (pane: Element) => Flow.flows.get(pane);

	private readonly panZoom: PanZoomInstance;
	private readonly nodeLookup: NodeLookup = new Map();
	private readonly drags = new Map<
		string,
		{ element: Element; drag: XYDragInstance }
	>();
	private readonly resizeObserver: ResizeObserver;
	private readonly reducedMotion = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	);
	private transform: [number, number, number] = [0, 0, 1];
	private size = { width: 0, height: 0 };
	private isFollowingFit = true;
	private settlesAt = 0;

	constructor(
		private readonly pane: HTMLElement,
		private args: FlowArgs,
		private readonly emit: (event: FlowEvent) => void,
	) {
		this.panZoom = XYPanZoom({
			domNode: pane,
			minZoom: MIN_ZOOM,
			maxZoom: MAX_ZOOM,
			viewport: { x: 0, y: 0, zoom: 1 },
			translateExtent: infiniteExtent,
			onDraggingChange: (isPanning) =>
				pane.toggleAttribute("data-panning", isPanning),
			onPanZoomStart: (event) => {
				if (event !== null) this.isFollowingFit = false;
			},
		});
		this.resizeObserver = new ResizeObserver(this.resize);
		this.resizeObserver.observe(pane);
		pane.addEventListener("focusin", this.revealFocusedNode);
		Flow.flows.set(pane, this);
		this.listen();
		this.adoptNodes();
		this.syncDrags();
		this.resize();
	}

	update(args: FlowArgs) {
		const previous = this.args;
		const previousBounds = getInternalNodesBounds(this.nodeLookup);
		this.args = args;
		this.adoptNodes();
		this.syncDrags();
		const hasNewInteraction = args.interaction !== previous.interaction;
		const isLocking = hasNewInteraction && args.interaction === "locked";
		if (hasNewInteraction) this.listen();
		const bounds = getInternalNodesBounds(this.nodeLookup);
		const isOutgrown =
			this.isFollowingFit && !Equal.equals(bounds, previousBounds);
		const hasNewRoom =
			args.layout !== previous.layout ||
			args.bottomInset !== previous.bottomInset;
		if (isLocking || isOutgrown || hasNewRoom) {
			this.fit(FIT_DURATION_IN_MS);
		}
	}

	fit(duration = 0) {
		this.isFollowingFit = true;
		this.settlesAt = performance.now() + duration;
		this.panZoom.setViewport(
			getViewportForBounds(
				getInternalNodesBounds(this.nodeLookup),
				this.size.width,
				this.size.height - this.args.bottomInset,
				MIN_ZOOM,
				MAX_FIT_ZOOM,
				"4%",
			),
			this.getMotion(duration),
		);
	}

	zoomBy(factor: number) {
		this.isFollowingFit = false;
		this.panZoom.scaleBy(factor, this.getMotion(ZOOM_DURATION_IN_MS));
	}

	destroy() {
		this.resizeObserver.disconnect();
		this.pane.removeEventListener("focusin", this.revealFocusedNode);
		for (const { drag } of this.drags.values()) drag.destroy();
		this.panZoom.destroy();
		Flow.flows.delete(this.pane);
	}

	private readonly resize = () => {
		const { clientWidth: width, clientHeight: height } = this.pane;
		const movedX = (width - this.size.width) / 2;
		const movedY = (height - this.size.height) / 2;
		this.size = { width, height };
		if (width === 0 || height === 0) return;
		if (this.isFollowingFit) {
			this.fit(Math.max(0, this.settlesAt - performance.now()));
			this.pane.setAttribute("data-ready", "");
			return;
		}
		const { x, y, zoom } = this.panZoom.getViewport();
		this.panZoom.setViewport({ x: x + movedX, y: y + movedY, zoom });
	};

	private listen() {
		const { interaction } = this.args;
		this.panZoom.update({
			lib: "flow",
			noPanClassName: "nopan",
			noWheelClassName: "nowheel",
			panOnDrag: interaction !== "locked",
			panOnScroll: false,
			panOnScrollMode: PanOnScrollMode.Free,
			panOnScrollSpeed: 0.5,
			zoomOnScroll: interaction === "full",
			zoomOnPinch: interaction !== "locked",
			zoomOnDoubleClick: false,
			zoomActivationKeyPressed: false,
			preventScrolling: interaction === "full",
			userSelectionActive: false,
			connectionInProgress: false,
			paneDragThreshold: DRAG_THRESHOLD,
			onTransformChange: (transform) => {
				this.transform = transform;
				const [x, y, zoom] = transform;
				this.pane.style.setProperty("--flow-x", `${x}px`);
				this.pane.style.setProperty("--flow-y", `${y}px`);
				this.pane.style.setProperty("--flow-zoom", String(zoom));
			},
		});
	}

	private getMotion(duration: number) {
		return duration === 0 || this.reducedMotion.matches
			? {}
			: { duration, ease: easeOut };
	}

	private adoptNodes() {
		adoptUserNodes(
			this.args.nodes.map(({ id, x, y, width, height }): NodeBase => ({
				id,
				position: { x, y },
				measured: { width, height },
				data: {},
			})),
			this.nodeLookup,
			new Map(),
		);
	}

	private syncDrags() {
		const canDrag = this.args.isDraggable && this.args.interaction !== "locked";
		const elements = new Map(
			[...this.pane.querySelectorAll<HTMLElement>("[data-flow-node]")].map(
				(element) => [element.dataset.flowNode, element],
			),
		);
		for (const [id, { element, drag }] of this.drags) {
			if (canDrag && elements.get(id) === element) continue;
			drag.destroy();
			this.drags.delete(id);
		}
		if (!canDrag) return;
		for (const [id, element] of elements) {
			if (id === undefined || this.drags.has(id)) continue;
			const drag = this.createDrag();
			drag.update({ domNode: element, nodeId: id });
			this.drags.set(id, { element, drag });
		}
	}

	private createDrag() {
		return XYDrag({
			getStoreItems: () => ({
				nodes: [],
				edges: [],
				nodeLookup: this.nodeLookup,
				nodeExtent: infiniteExtent,
				nodeOrigin: [0, 0],
				snapGrid: [1, 1],
				snapToGrid: false,
				multiSelectionActive: false,
				domNode: this.pane,
				transform: this.transform,
				autoPanOnNodeDrag: true,
				nodesDraggable: true,
				selectNodesOnDrag: false,
				nodeDragThreshold: DRAG_THRESHOLD,
				panBy: (delta) =>
					panBy({
						delta,
						panZoom: this.panZoom,
						transform: this.transform,
						translateExtent: infiniteExtent,
						...this.size,
					}),
				unselectNodesAndEdges: () => undefined,
				updateNodePositions: (nodes, isDragging) => {
					this.isFollowingFit = false;
					for (const [id, { position }] of nodes) {
						this.emit(
							isDragging
								? FlowEvent.Dragged({ id, ...position })
								: FlowEvent.Dropped({ id, ...position }),
						);
					}
				},
			}),
		});
	}

	private readonly revealFocusedNode = ({ target }: FocusEvent) => {
		if (!(target instanceof HTMLElement)) return;
		if (!target.matches(":focus-visible")) return;
		const node = this.nodeLookup.get(target.dataset.flowNode ?? "");
		if (node === undefined) return;
		const { width, height } = this.size;
		const isVisible = getNodesInside(
			this.nodeLookup,
			{ x: 0, y: 0, width, height },
			this.transform,
		).includes(node);
		if (isVisible) return;

		const zoom = this.transform[2];
		const { position, measured } = node;
		this.isFollowingFit = false;
		this.panZoom.setViewport(
			{
				x: width / 2 - (position.x + (measured.width ?? 0) / 2) * zoom,
				y: height / 2 - (position.y + (measured.height ?? 0) / 2) * zoom,
				zoom,
			},
			this.getMotion(ZOOM_DURATION_IN_MS),
		);
	};
}

export const AttachFlow = Mount.makeStream(
	"AttachFlow",
	{ args: FlowArgs },
	(pane: HTMLElement, args, changes) =>
		Stream.callback<FlowEvent>(
			Effect.fnUntraced(function* (queue) {
				const flow = yield* Effect.acquireRelease(
					Effect.sync(
						() =>
							new Flow(pane, args, (event) => Queue.offerUnsafe(queue, event)),
					),
					(flow) => Effect.sync(() => flow.destroy()),
				);
				yield* Stream.runForEach(changes, (args) =>
					Effect.sync(() => flow.update(args)),
				).pipe(Effect.forkScoped);
			}),
		),
);
