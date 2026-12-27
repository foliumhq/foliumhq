import { FitFlow, ZoomFlow } from "@foliumhq/ui/flow/flow-commands";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { PauseRollout } from "#deployments/commands/pause-rollout";
import { ResumeRollout } from "#deployments/commands/resume-rollout";
import { StartRollout } from "#deployments/commands/start-rollout";
import { StopRollout } from "#deployments/commands/stop-rollout";
import { WatchRollout } from "#deployments/queries/watch-rollout";
import { isRolloutActive } from "#domain/deployments/rollout";
import { getPlacements } from "#domain/projects/placement";
import { MoveService } from "../../commands/move-service";
import { GetProject } from "../../queries/get-project";
import { ActivityFeed, Feed } from "./activity-feed";
import {
	CanvasCard,
	getCanvasLayout,
	getCanvasPosition,
	getScreen,
	Screen,
} from "./canvas-layout";
import { Grouping } from "./grouping";
import { CanvasRef, FlowRef, ServiceCanvas } from "./service-canvas";
import { ServiceCardRef } from "./service-card";
import { CloseInspectorRef, ServiceInspector } from "./service-inspector";
import { Stage } from "./stage";
import { ExpandRef, WorkspaceBar } from "./workspace-bar";
import { WorkspaceControls } from "./workspace-controls";

const IDLE_STEP = -1;
const ZOOM_STEP = 1.25;

export const ProjectWorkspaceMessage = UiSchema.TaggedEnum({
	SelectedGrouping: { grouping: Grouping },
	ClickedServiceCard: { key: Schema.String },
	EnteredServiceCard: { serviceId: Schema.String },
	LeftServiceCard: {},
	RequestedCloseInspector: {},
	ClickedServiceServers: {},
	ClickedActivityEntry: { key: Schema.String },
	ClickedPlay: {},
	ClickedStop: {},
	RequestedRollout: {},
	ChangedRolloutStep: { step: Schema.Number },
	SucceededStartRollout: {},
	FailedStartRollout: {},
	SelectedFeed: { feed: Feed },
	ToggledActivity: {},
	ClickedExpand: {},
	StartedOpening: {},
	PressedEscape: {},
	ChangedCompact: { isCompact: Schema.Boolean },
	ChangedPointer: { isCoarse: Schema.Boolean },
	ResizedCanvas: { width: Schema.Number },
	CompletedRegroup: {},
	DraggedServiceCard: { card: CanvasCard },
	DroppedServiceCard: { card: CanvasCard },
	FailedMoveService: {},
	ClickedZoomIn: {},
	ClickedZoomOut: {},
	ClickedFit: {},
});

export const ProjectWorkspaceEvents = UiSchema.TaggedEnum({
	RequestedExpand: {},
	RequestedCollapse: {},
});

function getInteraction(stage: Stage, isPointerCoarse: boolean) {
	if (stage === "open") return "full";
	if (stage === "preview" && !isPointerCoarse) return "drag";
	return "locked";
}

function focusCard(key: string) {
	return HtmlCommand.Focus.make({
		ref: ServiceCardRef.at(key),
		options: { preventScroll: true },
	}).pipe(Command.asNoop);
}

const focusExpand = HtmlCommand.Focus.make({
	ref: ExpandRef,
	options: { preventScroll: true },
}).pipe(Command.asNoop);

const focusCloseInspector = HtmlCommand.Focus.make({
	ref: CloseInspectorRef,
	options: { preventScroll: true },
}).pipe(Command.asNoop);

const settleRegroup = HtmlCommand.waitForAnimations(CanvasRef, () =>
	ProjectWorkspaceMessage.CompletedRegroup(),
);

export const ProjectWorkspaceNoDeps = Html.component({
	name: "ProjectWorkspace",
	props: Schema.Struct({
		projectId: Schema.String,
		stage: Stage,
		rolloutRequests: Schema.Number,
	}),
	model: Schema.Struct({
		grouping: Grouping,
		selectedKey: Schema.NullOr(Schema.String),
		hoveredServiceId: Schema.NullOr(Schema.String),
		feed: Feed,
		rolloutStep: Schema.Number,
		hasStartFailed: Schema.Boolean,
		isActivityFolded: Schema.Boolean,
		isCompact: Schema.Boolean,
		isPointerCoarse: Schema.Boolean,
		screen: Schema.NullOr(Screen),
		isRegrouping: Schema.Boolean,
		draggedCard: Schema.NullOr(CanvasCard),
	}),
	message: ProjectWorkspaceMessage,
	events: ProjectWorkspaceEvents,
	queries: {
		project: {
			query: GetProject,
			args: ({ props }) => ({ id: props.projectId }),
		},
		rollout: {
			query: WatchRollout,
			args: ({ props }) => ({ projectId: props.projectId }),
			onChange: (result) =>
				AsyncResult.isSuccess(result)
					? ProjectWorkspaceMessage.ChangedRolloutStep({
							step: result.value?.currentStep ?? IDLE_STEP,
						})
					: undefined,
		},
	},
}).make({
	init: () => ({
		grouping: "services" as const,
		selectedKey: null,
		hoveredServiceId: null,
		feed: "deployments" as const,
		rolloutStep: IDLE_STEP,
		hasStartFailed: false,
		isActivityFolded: false,
		isCompact: false,
		isPointerCoarse: false,
		screen: null,
		isRegrouping: false,
		draggedCard: null,
	}),
	onPropsChange: (props, previous) => {
		if (props.rolloutRequests !== previous.rolloutRequests) {
			return ProjectWorkspaceMessage.RequestedRollout();
		}
		return props.stage === "lifted" && previous.stage !== "lifted"
			? ProjectWorkspaceMessage.StartedOpening()
			: undefined;
	},
	update: ($, message) => {
		const { model, props } = $;
		const { projectId } = props;
		const isClosed = props.stage === "preview" || props.stage === "closing";
		const rollout = AsyncResult.isSuccess($.queries.rollout)
			? $.queries.rollout.value
			: null;
		const placements = AsyncResult.isSuccess($.queries.project)
			? getPlacements($.queries.project.value)
			: [];

		const closeInspector = () =>
			model.selectedKey === null
				? model
				: $.evolve({ selectedKey: null, hoveredServiceId: null }).run(
						focusCard(model.selectedKey),
					);
		const openInspector = (key: string) =>
			$.evolve({ selectedKey: key }).run(focusCloseInspector);
		const requestCollapse = () =>
			$.run(focusExpand).emit(ProjectWorkspaceEvents.RequestedCollapse());
		const startRollout = () =>
			$.evolve({ hasStartFailed: false }).run(
				StartRollout.make({ projectId }).pipe(
					Command.match({
						onSuccess: () => ProjectWorkspaceMessage.SucceededStartRollout(),
						onFailure: () => ProjectWorkspaceMessage.FailedStartRollout(),
					}),
				),
			);

		return ProjectWorkspaceMessage.match(message, {
			SelectedGrouping: ({ grouping }) =>
				grouping === model.grouping
					? model
					: $.evolve({
							grouping,
							selectedKey: null,
							hoveredServiceId: null,
							isRegrouping: true,
						}).run(StopRollout.make({ projectId }), settleRegroup),
			ClickedServiceCard: ({ key }) =>
				key === model.selectedKey ? closeInspector() : openInspector(key),
			EnteredServiceCard: ({ serviceId }) =>
				$.evolve({ hoveredServiceId: serviceId }),
			LeftServiceCard: () => $.evolve({ hoveredServiceId: null }),
			RequestedCloseInspector: closeInspector,
			ClickedServiceServers: () =>
				model.selectedKey === null
					? model
					: $.evolve({
							grouping: "servers" as const,
							selectedKey: null,
							isRegrouping: true,
						}).run(focusCard(model.selectedKey), settleRegroup),
			ClickedActivityEntry: ({ key }) => openInspector(key),
			ClickedPlay: () => {
				switch (rollout?.status) {
					case "running":
						return $.run(PauseRollout.make({ projectId }));
					case "paused":
						return $.run(ResumeRollout.make({ projectId }));
					default:
						return startRollout();
				}
			},
			ClickedStop: () => $.run(StopRollout.make({ projectId })),
			RequestedRollout: startRollout,
			ChangedRolloutStep: ({ step }) => {
				if (step === model.rolloutStep) return model;
				if (step !== 0 && step !== 1) return $.evolve({ rolloutStep: step });
				const next = $.evolve({
					rolloutStep: step,
					grouping: step === 0 ? ("services" as const) : ("servers" as const),
					selectedKey: null,
					isRegrouping: true,
				}).run(settleRegroup);
				return model.selectedKey === null
					? next
					: next.run(focusCard(model.selectedKey));
			},
			SucceededStartRollout: () => model,
			FailedStartRollout: () => $.evolve({ hasStartFailed: true }),
			SelectedFeed: ({ feed }) => $.evolve({ feed, isActivityFolded: false }),
			ToggledActivity: () =>
				$.evolve({ isActivityFolded: (isFolded) => !isFolded }),
			ClickedExpand: () =>
				isClosed
					? $.emit(ProjectWorkspaceEvents.RequestedExpand())
					: requestCollapse(),
			StartedOpening: () => $.run(focusExpand),
			PressedEscape: () =>
				model.selectedKey === null ? requestCollapse() : closeInspector(),
			ChangedCompact: ({ isCompact }) => $.evolve({ isCompact }),
			ChangedPointer: ({ isCoarse }) => $.evolve({ isPointerCoarse: isCoarse }),
			ResizedCanvas: ({ width }) => {
				const screen = getScreen(width);
				if (width === 0 || screen === model.screen) return model;
				return model.screen === null
					? $.evolve({ screen })
					: $.evolve({ screen, isRegrouping: true }).run(settleRegroup);
			},
			CompletedRegroup: () => $.evolve({ isRegrouping: false }),
			DraggedServiceCard: ({ card }) => $.evolve({ draggedCard: card }),
			DroppedServiceCard: ({ card }) => {
				const service = placements.find(({ key }) => key === card.id)?.service;
				if (service === undefined || model.screen === null) return model;
				return $.evolve({ draggedCard: null }).run(
					MoveService.make({
						projectId,
						serviceId: service.id,
						position: getCanvasPosition(card, model.screen),
					}).pipe(
						Command.match({
							onSuccess: () => Component.noop,
							onFailure: () => ProjectWorkspaceMessage.FailedMoveService(),
						}),
					),
				);
			},
			FailedMoveService: () => model,
			ClickedZoomIn: () =>
				$.run(
					ZoomFlow.make({ ref: FlowRef, factor: ZOOM_STEP }).pipe(
						Command.asNoop,
					),
				),
			ClickedZoomOut: () =>
				$.run(
					ZoomFlow.make({ ref: FlowRef, factor: 1 / ZOOM_STEP }).pipe(
						Command.asNoop,
					),
				),
			ClickedFit: () =>
				$.run(FitFlow.make({ ref: FlowRef }).pipe(Command.asNoop)),
		});
	},
	subscriptions: ({ model, props }) => [
		HtmlSubscription.onMediaQuery("(max-width: 1050px)", (isCompact) =>
			ProjectWorkspaceMessage.ChangedCompact({ isCompact }),
		),
		HtmlSubscription.onMediaQuery("(pointer: coarse)", (isCoarse) =>
			ProjectWorkspaceMessage.ChangedPointer({ isCoarse }),
		),
		(model.selectedKey !== null || props.stage !== "preview") &&
			HtmlSubscription.shortcuts([
				{ key: "Escape", message: ProjectWorkspaceMessage.PressedEscape() },
			]),
	],
	view: (h, model) => {
		const { stage } = h.props;
		const { grouping, selectedKey, hoveredServiceId, feed, isActivityFolded } =
			model;
		const rollout = AsyncResult.isSuccess(h.queries.rollout)
			? h.queries.rollout.value
			: null;
		const workspace = h.div
			.class("workspace", rollout !== null && "started")
			.attrs({ "data-stage": stage, "data-grouping": grouping });

		return AsyncResult.match(h.queries.project, {
			onInitial: () => workspace.attr("aria-busy", "true"),
			onFailure: () =>
				workspace.children(
					h.p
						.class("workspace-notice")
						.attr("role", "alert")
						.children("Couldn’t load this project."),
				),
			onSuccess: ({ value: project }) => {
				const placements = getPlacements(project);
				const selected = placements.find(({ key }) => key === selectedKey);
				const isBuilding = rollout?.currentStep === 0;
				const tracedServiceId =
					selected?.service.id ??
					hoveredServiceId ??
					(isBuilding ? rollout.serviceId : null);

				return workspace
					.class(isRolloutActive(rollout) && "deploying")
					.class(rollout?.status === "paused" && "paused")
					.children(
						WorkspaceBar(h, {
							project,
							grouping,
							isExpanded: stage !== "preview",
							onSelectGrouping: (grouping) =>
								ProjectWorkspaceMessage.SelectedGrouping({ grouping }),
							onToggleExpanded: ProjectWorkspaceMessage.ClickedExpand(),
						}),
						h.div
							.class("workspace-body", selected !== undefined && "inspecting")
							.children(
								ServiceCanvas(h, {
									project,
									placements,
									layout: getCanvasLayout(
										project,
										placements,
										grouping,
										model.screen ?? "desktop",
										model.draggedCard,
									),
									screen: model.screen,
									interaction: getInteraction(stage, model.isPointerCoarse),
									isRegrouping: model.isRegrouping,
									rollout,
									grouping,
									selectedKey,
									tracedServiceId:
										grouping === "services" ? tracedServiceId : null,
									isCompact: model.isCompact,
									onPressCard: (key) =>
										ProjectWorkspaceMessage.ClickedServiceCard({ key }),
									onEnterCard: (serviceId) =>
										ProjectWorkspaceMessage.EnteredServiceCard({ serviceId }),
									onLeaveCard: ProjectWorkspaceMessage.LeftServiceCard(),
									onResize: (width) =>
										ProjectWorkspaceMessage.ResizedCanvas({ width }),
									onDragCard: (card) =>
										ProjectWorkspaceMessage.DraggedServiceCard({ card }),
									onDropCard: (card) =>
										ProjectWorkspaceMessage.DroppedServiceCard({ card }),
									onZoomIn: ProjectWorkspaceMessage.ClickedZoomIn(),
									onZoomOut: ProjectWorkspaceMessage.ClickedZoomOut(),
									onFit: ProjectWorkspaceMessage.ClickedFit(),
									onPressBackground:
										ProjectWorkspaceMessage.RequestedCloseInspector(),
								}),
								selected !== undefined &&
									ServiceInspector(h, {
										placement: selected,
										grouping,
										onClose: ProjectWorkspaceMessage.RequestedCloseInspector(),
										onPressServers:
											ProjectWorkspaceMessage.ClickedServiceServers(),
									}),
							),
						WorkspaceControls(h, {
							project,
							rollout,
							feed,
							isActivityFolded,
							hasStartFailed: model.hasStartFailed,
							onSelectFeed: (feed) =>
								ProjectWorkspaceMessage.SelectedFeed({ feed }),
							onToggleActivity: ProjectWorkspaceMessage.ToggledActivity(),
							onPlay: ProjectWorkspaceMessage.ClickedPlay(),
							onStop: ProjectWorkspaceMessage.ClickedStop(),
						}),
						ActivityFeed(h, {
							placements,
							recentServiceIds: project.recentServiceIds,
							rollout,
							feed,
							isFolded: isActivityFolded || stage === "preview",
							onPressEntry: (key) =>
								ProjectWorkspaceMessage.ClickedActivityEntry({ key }),
						}),
					);
			},
		});
	},
});

export const ProjectWorkspace = ProjectWorkspaceNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(
			GetProject.layer,
			MoveService.layer,
			WatchRollout.layer,
			StartRollout.layer,
			PauseRollout.layer,
			ResumeRollout.layer,
			StopRollout.layer,
		),
	),
);
