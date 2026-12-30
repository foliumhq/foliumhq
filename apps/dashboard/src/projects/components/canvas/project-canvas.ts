import { DatabaseHost } from "@foliumhq/api/hosting";
import { DatabaseEngine, DeletedService } from "@foliumhq/api/project";
import { isHosted } from "@foliumhq/api/service-status";
import { FitFlow, ZoomFlow } from "@foliumhq/ui/flow/flow-commands";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { Redeploy } from "#deployments/commands/redeploy";
import { getReposError } from "#repos/queries/get-repos-error";
import { SearchRepos } from "#repos/queries/search-repos";
import { RenameServer } from "#servers/commands/rename-server";
import { AddServerDialog } from "#servers/components/add-server-dialog";
import { getServerWait } from "#servers/get-server-wait";
import { WatchServers } from "#servers/queries/watch-servers";
import { WatchSession } from "#session/queries/watch-session";
import { AddDatabase } from "../../commands/add-database";
import { CancelMove } from "../../commands/cancel-move";
import { DeployRepo } from "../../commands/deploy-repo";
import { MoveService } from "../../commands/move-service";
import { RemoveImport } from "../../commands/remove-import";
import { RestoreService } from "../../commands/restore-service";
import { SetPlacement } from "../../commands/set-placement";
import { ListHostOffers } from "../../queries/list-host-offers";
import { WatchDeletedServices } from "../../queries/watch-deleted-services";
import { WatchProject } from "../../queries/watch-project";
import { DeleteServiceDialog, ServiceDeletion } from "../delete-service-dialog";
import { DatabaseMove, MoveDatabaseDialog } from "../move-database-dialog";
import { ProjectMenu } from "../project-menu";
import { ServiceDrawer } from "../service-drawer";
import { WorkspaceNotice } from "../workspace-notice";
import { CanvasBar, ExpandRef } from "./canvas-bar";
import {
	CanvasCard,
	getCanvasPosition,
	getCards,
	getScreen,
	Screen,
} from "./canvas-layout";
import { DeletedServices } from "./deleted-services";
import { RepoPalette } from "./repo-palette";
import { FlowRef, ServiceCanvas } from "./service-canvas";
import { Stage } from "./stage";

const ZOOM_STEP = 1.25;

const ProjectCanvasMessage = UiSchema.TaggedEnum({
	UpdatedSearch: { search: Schema.String },
	SubmittedSearch: {},
	ClickedRepo: { repo: Schema.String },
	ClickedDatabase: { engine: DatabaseEngine },
	ClickedAdd: {},
	ClickedServiceCard: { serviceId: Schema.String },
	ClickedServers: { serviceId: Schema.String },
	ClickedAutomatic: {},
	ClickedServer: { serverId: Schema.String },
	ClickedAddServer: {},
	ClickedHost: { host: DatabaseHost },
	RequestedCloseMove: {},
	RequestedCloseServerDialog: {},
	StartedRenameServer: {},
	RequestedRenameServer: { serverId: Schema.String, name: Schema.String },
	ClickedRedeploy: { serviceId: Schema.String },
	ClickedDelete: { serviceId: Schema.String },
	ClickedPurge: { service: DeletedService },
	RequestedCloseDelete: {},
	ClickedRestore: { serviceId: Schema.String },
	ChangedProjectMenu: { isActive: Schema.Boolean },
	RequestedDeploy: {},
	SelectedDeployment: { serviceId: Schema.String },
	ClickedBackground: {},
	PressedEscape: {},
	ClickedExpand: {},
	StartedOpening: {},
	ChangedPointer: { isCoarse: Schema.Boolean },
	ResizedCanvas: { width: Schema.Finite },
	DraggedServiceCard: { card: CanvasCard },
	DroppedServiceCard: { card: CanvasCard },
	ClickedZoomIn: {},
	ClickedZoomOut: {},
	ClickedFit: {},
	FailedRequest: { reason: Schema.String },
	ClickedDismissNotice: {},
});

const ProjectCanvasEvents = UiSchema.TaggedEnum({
	RequestedExpand: {},
	RequestedCollapse: {},
});

function getInteraction(stage: Stage, isPointerCoarse: boolean) {
	if (stage === "open") return "full";
	if (stage === "preview" && !isPointerCoarse) return "drag";
	return "locked";
}

const focusExpand = HtmlCommand.Focus.make({
	ref: ExpandRef,
	options: { preventScroll: true },
}).pipe(Command.asNoop);

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const reportFailure = Command.match({
	onSuccess: () => Component.noop,
	onFailure: () => ProjectCanvasMessage.FailedRequest({ reason: UNREACHABLE }),
});

const reportUnavailable = Command.match({
	onSuccess: () => Component.noop,
	onFailure: (error: { readonly _tag: string; readonly message?: string }) =>
		ProjectCanvasMessage.FailedRequest({
			reason:
				error._tag === "Unavailable" && error.message !== undefined
					? error.message
					: UNREACHABLE,
		}),
});

const ProjectCanvasNoDeps = Html.component({
	name: "ProjectCanvas",
	props: Schema.Struct({
		projectId: Schema.String,
		stage: Stage,
		deployRequests: Schema.Finite,
		canCollapse: Schema.Boolean,
	}),
	model: Schema.Struct({
		search: Schema.String,
		isPaletteOpen: Schema.Boolean,
		selectedServiceId: Schema.NullOr(Schema.String),
		menuServiceId: Schema.NullOr(Schema.String),
		isServerDialogOpen: Schema.Boolean,
		deletion: Schema.NullOr(ServiceDeletion),
		move: Schema.NullOr(DatabaseMove),
		isProjectMenuActive: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
		isPointerCoarse: Schema.Boolean,
		screen: Schema.NullOr(Screen),
		draggedCard: Schema.NullOr(CanvasCard),
	}),
	message: ProjectCanvasMessage,
	events: ProjectCanvasEvents,
	queries: {
		session: { query: WatchSession, args: () => ({}) },
		offers: { query: ListHostOffers, args: () => ({}) },
		project: {
			query: WatchProject,
			args: ({ props }) => ({ projectId: props.projectId }),
		},
		servers: {
			query: WatchServers,
			args: ({ queries }) =>
				AsyncResult.isSuccess(queries.project)
					? { organizationId: queries.project.value.organizationId }
					: undefined,
		},
		repos: {
			query: SearchRepos,
			debounce: "200 millis",
			args: ({ model, queries }) =>
				model.isPaletteOpen ||
				(AsyncResult.isSuccess(queries.project) &&
					queries.project.value.services.length === 0)
					? { search: model.search }
					: undefined,
		},
		deleted: {
			query: WatchDeletedServices,
			args: ({ model, props, queries }) =>
				model.isPaletteOpen ||
				(AsyncResult.isSuccess(queries.project) &&
					queries.project.value.services.length === 0)
					? { projectId: props.projectId }
					: undefined,
		},
	},
}).make({
	init: () => ({
		search: "",
		isPaletteOpen: false,
		selectedServiceId: null,
		menuServiceId: null,
		isServerDialogOpen: false,
		deletion: null,
		move: null,
		isProjectMenuActive: false,
		error: null,
		isPointerCoarse: false,
		screen: null,
		draggedCard: null,
	}),
	onPropsChange: (props, previous) => {
		if (props.deployRequests !== previous.deployRequests) {
			return ProjectCanvasMessage.RequestedDeploy();
		}
		return props.stage === "lifted" && previous.stage !== "lifted"
			? ProjectCanvasMessage.StartedOpening()
			: undefined;
	},
	update: ($, message) => {
		const { model, props } = $;
		const { projectId } = props;
		const isClosed = props.stage === "preview" || props.stage === "closing";
		const services = AsyncResult.isSuccess($.queries.project)
			? $.queries.project.value.services
			: [];
		const imports = AsyncResult.isSuccess($.queries.project)
			? $.queries.project.value.imports
			: [];
		const menuService = services.find(({ id }) => id === model.menuServiceId);

		const requestCollapse = () =>
			$.run(focusExpand).emit(ProjectCanvasEvents.RequestedCollapse());
		const deployRepo = (repo: string) =>
			$.evolve({ isPaletteOpen: false, search: "", error: null }).run(
				DeployRepo.make({ projectId, repo }).pipe(reportUnavailable),
			);
		const redeploy = (serviceId: string) =>
			$.evolve({ selectedServiceId: serviceId, error: null }).run(
				Redeploy.make({ serviceId }).pipe(reportFailure),
			);

		return ProjectCanvasMessage.match(message, {
			UpdatedSearch: ({ search }) => $.evolve({ search }),
			SubmittedSearch: () =>
				model.search.trim() === "" ? model : deployRepo(model.search.trim()),
			ClickedRepo: ({ repo }) => deployRepo(repo),
			ClickedDatabase: ({ engine }) =>
				$.evolve({ isPaletteOpen: false, search: "", error: null }).run(
					AddDatabase.make({ projectId, engine }).pipe(reportFailure),
				),
			ClickedAdd: () =>
				$.evolve({
					isPaletteOpen: (isOpen) => !isOpen,
					menuServiceId: null,
				}),
			ClickedServiceCard: ({ serviceId }) =>
				$.evolve({
					selectedServiceId:
						serviceId === model.selectedServiceId ? null : serviceId,
					menuServiceId: null,
				}),
			ClickedServers: ({ serviceId }) =>
				$.evolve({
					menuServiceId: serviceId === model.menuServiceId ? null : serviceId,
				}),
			ClickedAutomatic: () =>
				menuService === undefined || menuService.placement.isAutomatic
					? $.evolve({ menuServiceId: null })
					: $.evolve({ menuServiceId: null }).run(
							SetPlacement.make({
								serviceId: menuService.id,
								placement: { ...menuService.placement, isAutomatic: true },
							}).pipe(reportUnavailable),
						),
			ClickedServer: ({ serverId }) =>
				menuService === undefined ||
				(!menuService.placement.isAutomatic &&
					menuService.placement.serverIds.join() === serverId)
					? $.evolve({ menuServiceId: null })
					: $.evolve({ menuServiceId: null }).run(
							SetPlacement.make({
								serviceId: menuService.id,
								placement: { isAutomatic: false, serverIds: [serverId] },
							}).pipe(reportUnavailable),
						),
			ClickedAddServer: () =>
				$.evolve({
					isServerDialogOpen: true,
					menuServiceId: null,
					error: null,
				}),
			ClickedHost: ({ host }) => {
				if (menuService === undefined) return model;
				const { id: serviceId, name, placement } = menuService;
				const server = AsyncResult.isSuccess($.queries.servers)
					? $.queries.servers.value.find(({ id }) =>
							placement.serverIds.includes(id),
						)
					: undefined;
				const offer = AsyncResult.isSuccess($.queries.offers)
					? $.queries.offers.value.find((offer) => offer.host === host)
					: undefined;
				if (offer === undefined) return model;
				const connections = AsyncResult.isSuccess($.queries.project)
					? $.queries.project.value.connections
					: [];
				return $.evolve({
					menuServiceId: null,
					error: null,
					move: {
						serviceId,
						name,
						host,
						server: server?.name ?? "your server",
						pricePerMonth: offer.pricePerMonth,
						apps: services
							.filter(({ id }) =>
								connections.some(
									({ from, to }) => from === id && to === serviceId,
								),
							)
							.map((app) => app.name),
						restarts: menuService.restartsToMove,
					},
				});
			},
			RequestedCloseMove: () => $.evolve({ move: null }),
			StartedRenameServer: () => $.evolve({ error: null }),
			RequestedRenameServer: ({ serverId, name }) =>
				AsyncResult.isSuccess($.queries.project)
					? $.evolve({ error: null }).run(
							RenameServer.make({
								organizationId: $.queries.project.value.organizationId,
								serverId,
								name,
							}).pipe(reportUnavailable),
						)
					: model,
			RequestedCloseServerDialog: () => $.evolve({ isServerDialogOpen: false }),
			ClickedRedeploy: ({ serviceId }) => redeploy(serviceId),
			ClickedDelete: ({ serviceId }) => {
				const service = services.find(({ id }) => id === serviceId);
				if (service === undefined) return model;
				const { id, name, kind } = service;
				const host =
					service.hosting !== null && isHosted(service)
						? service.hosting.host
						: null;
				return $.evolve({
					deletion: { id, name, kind, host, isForGood: false },
				});
			},
			ClickedPurge: ({ service: { id, name, kind, host } }) =>
				$.evolve({ deletion: { id, name, kind, host, isForGood: true } }),
			RequestedCloseDelete: () => $.evolve({ deletion: null }),
			ClickedRestore: ({ serviceId }) =>
				$.evolve({ isPaletteOpen: false, search: "", error: null }).run(
					RestoreService.make({ serviceId }).pipe(reportUnavailable),
				),
			ChangedProjectMenu: ({ isActive }) =>
				$.evolve({ isProjectMenuActive: isActive }),
			RequestedDeploy: () => {
				const service =
					services.find(({ kind }) => kind === "api") ?? services[0];
				return service === undefined ? model : redeploy(service.id);
			},
			SelectedDeployment: ({ serviceId }) =>
				$.evolve({ selectedServiceId: serviceId, menuServiceId: null }),
			ClickedBackground: () =>
				$.evolve({ selectedServiceId: null, menuServiceId: null }),
			PressedEscape: () => {
				if (model.menuServiceId !== null) {
					return $.evolve({ menuServiceId: null });
				}
				if (model.isPaletteOpen) return $.evolve({ isPaletteOpen: false });
				if (model.selectedServiceId !== null) {
					return $.evolve({ selectedServiceId: null });
				}
				return props.canCollapse ? requestCollapse() : model;
			},
			ClickedExpand: () =>
				isClosed
					? $.emit(ProjectCanvasEvents.RequestedExpand())
					: requestCollapse(),
			StartedOpening: () => $.run(focusExpand),
			ChangedPointer: ({ isCoarse }) => $.evolve({ isPointerCoarse: isCoarse }),
			ResizedCanvas: ({ width }) =>
				width === 0 ? model : $.evolve({ screen: getScreen(width) }),
			DraggedServiceCard: ({ card }) => $.evolve({ draggedCard: card }),
			DroppedServiceCard: ({ card }) =>
				model.screen === null
					? model
					: $.evolve({ draggedCard: null }).run(
							MoveService.make({
								projectId,
								serviceId: card.id,
								position: getCanvasPosition(card, services, model.screen),
							}).pipe(reportFailure),
						),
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
			FailedRequest: ({ reason }) => $.evolve({ error: reason }),
			ClickedDismissNotice: () => {
				const failedMove = services.find(
					({ hosting }) =>
						hosting?.status === "failed" && hosting.error !== null,
				);
				if (model.error === null && failedMove !== undefined) {
					return $.run(
						CancelMove.make({ serviceId: failedMove.id }).pipe(reportFailure),
					);
				}
				const failed = imports.find(({ status }) => status === "failed");
				if (model.error !== null || failed === undefined) {
					return $.evolve({ error: null });
				}
				return $.run(
					RemoveImport.make({ importId: failed.id }).pipe(reportFailure),
				);
			},
		});
	},
	subscriptions: ({ model, props }) => [
		HtmlSubscription.onMediaQuery("(pointer: coarse)", (isCoarse) =>
			ProjectCanvasMessage.ChangedPointer({ isCoarse }),
		),
		(model.selectedServiceId !== null ||
			model.menuServiceId !== null ||
			props.stage !== "preview") &&
			!model.isServerDialogOpen &&
			model.deletion === null &&
			model.move === null &&
			!model.isProjectMenuActive &&
			HtmlSubscription.shortcuts([
				{ key: "Escape", message: ProjectCanvasMessage.PressedEscape() },
			]),
	],
	view: (h, model) => {
		const { stage } = h.props;
		const isPreview = stage === "preview";
		const canvas = h.div.class("workspace").attrs({ "data-stage": stage });

		return AsyncResult.match(h.queries.project, {
			onInitial: () => canvas.attr("aria-busy", "true"),
			onFailure: () =>
				canvas.children(
					h.p
						.class("workspace-notice")
						.attr("role", "alert")
						.children("Couldn’t load this project."),
				),
			onSuccess: ({ value: project }) => {
				const servers = AsyncResult.isSuccess(h.queries.servers)
					? h.queries.servers.value
					: [];
				const organization = AsyncResult.isSuccess(h.queries.session)
					? h.queries.session.value.organizations.find(
							({ id }) => id === project.organizationId,
						)
					: undefined;
				const reading = project.imports.find(
					({ status }) => status === "reading",
				);
				const failed = project.imports.find(
					({ status }) => status === "failed",
				);
				const isEmpty = project.services.length === 0;
				const loadedServers = AsyncResult.isSuccess(h.queries.servers)
					? servers
					: null;
				const serverWaits = new Map(
					project.services.map((service) => [
						service.id,
						getServerWait(service, service.deployment, loadedServers),
					]),
				);
				const failedMove = project.services.find(
					({ hosting }) =>
						hosting?.status === "failed" && hosting.error !== null,
				);
				const moveError =
					failedMove === undefined
						? null
						: `${failedMove.name} didn’t move. ${failedMove.hosting?.error}`;
				const notice = model.error ?? moveError ?? failed?.error ?? null;

				return canvas.children(
					CanvasBar(h, {
						organization: organization ?? null,
						title: isPreview
							? [h.span(project.name)]
							: [
									ProjectMenu(h, {
										key: "project-menu",
										props: { project },
										onEmit: {
											ChangedMode: ({ mode }) =>
												ProjectCanvasMessage.ChangedProjectMenu({
													isActive: mode !== "closed",
												}),
											FailedRename: ({ reason }) =>
												ProjectCanvasMessage.FailedRequest({ reason }),
										},
									}),
								],
						serverCount: servers.length,
						isServerNeeded: [...serverWaits.values()].includes("needed"),
						canAdd: !isEmpty && !isPreview,
						isExpanded: !isPreview,
						canToggleExpanded: isPreview || h.props.canCollapse,
						onPressAdd: ProjectCanvasMessage.ClickedAdd(),
						onPressServers: ProjectCanvasMessage.ClickedAddServer(),
						onToggleExpanded: ProjectCanvasMessage.ClickedExpand(),
					}),
					h.div
						.class("workspace-body")
						.style({ viewTransitionName: `project-${project.id}` })
						.children(
							notice !== null &&
								WorkspaceNotice(h, {
									notice,
									onDismiss: ProjectCanvasMessage.ClickedDismissNotice(),
								}),
							isEmpty || model.isPaletteOpen
								? RepoPalette(h, {
										search: model.search,
										repos: AsyncResult.isSuccess(h.queries.repos)
											? h.queries.repos.value.repos
											: null,
										connectUrl: AsyncResult.isSuccess(h.queries.repos)
											? h.queries.repos.value.connectUrl
											: null,
										reposError: getReposError(h.queries.repos),
										reading: reading === undefined ? null : reading.repo,
										onUpdateSearch: (search) =>
											ProjectCanvasMessage.UpdatedSearch({ search }),
										onSubmitSearch: ProjectCanvasMessage.SubmittedSearch(),
										onPressRepo: (repo) =>
											ProjectCanvasMessage.ClickedRepo({ repo }),
										onPressDatabase: (engine) =>
											ProjectCanvasMessage.ClickedDatabase({ engine }),
										children: [
											DeletedServices(h, {
												services: AsyncResult.isSuccess(h.queries.deleted)
													? h.queries.deleted.value
													: [],
												onPressRestore: (serviceId) =>
													ProjectCanvasMessage.ClickedRestore({ serviceId }),
												onPressPurge: (service) =>
													ProjectCanvasMessage.ClickedPurge({ service }),
											}),
										],
									})
								: ServiceCanvas(h, {
										project,
										servers,
										serverWaits,
										offers: AsyncResult.isSuccess(h.queries.offers)
											? h.queries.offers.value
											: [],
										cards: getCards(
											project.services,
											model.screen ?? "desktop",
											model.draggedCard,
										),
										screen: model.screen,
										interaction: getInteraction(stage, model.isPointerCoarse),
										selectedServiceId: model.selectedServiceId,
										menuServiceId: model.menuServiceId,
										onResize: (width) =>
											ProjectCanvasMessage.ResizedCanvas({ width }),
										onDragCard: (card) =>
											ProjectCanvasMessage.DraggedServiceCard({ card }),
										onDropCard: (card) =>
											ProjectCanvasMessage.DroppedServiceCard({ card }),
										onPressCard: (serviceId) =>
											ProjectCanvasMessage.ClickedServiceCard({ serviceId }),
										onPressServers: (serviceId) =>
											ProjectCanvasMessage.ClickedServers({ serviceId }),
										onPressAutomatic: ProjectCanvasMessage.ClickedAutomatic(),
										onPressServer: (serverId) =>
											ProjectCanvasMessage.ClickedServer({ serverId }),
										onPressAddServer: ProjectCanvasMessage.ClickedAddServer(),
										onPressHost: (host) =>
											ProjectCanvasMessage.ClickedHost({ host }),
										onPressBackground: ProjectCanvasMessage.ClickedBackground(),
										onZoomIn: ProjectCanvasMessage.ClickedZoomIn(),
										onZoomOut: ProjectCanvasMessage.ClickedZoomOut(),
										onFit: ProjectCanvasMessage.ClickedFit(),
									}),
						),
					!isEmpty &&
						ServiceDrawer(h, {
							key: "drawer",
							props: {
								services: project.services,
								selectedServiceId: model.selectedServiceId,
								isPreview,
								organizationId: project.organizationId,
								servers: loadedServers,
							},
							onEmit: {
								Selected: ({ serviceId }) =>
									ProjectCanvasMessage.SelectedDeployment({ serviceId }),
								RequestedRedeploy: ({ serviceId }) =>
									ProjectCanvasMessage.ClickedRedeploy({ serviceId }),
								RequestedDelete: ({ serviceId }) =>
									ProjectCanvasMessage.ClickedDelete({ serviceId }),
							},
						}),
					model.isServerDialogOpen &&
						AddServerDialog(h, {
							key: "add-server",
							props: {
								organizationId: project.organizationId,
								renameError: model.error,
							},
							onEmit: {
								StartedRename: () => ProjectCanvasMessage.StartedRenameServer(),
								RequestedRename: ({ serverId, name }) =>
									ProjectCanvasMessage.RequestedRenameServer({
										serverId,
										name,
									}),
								RequestedClose: () =>
									ProjectCanvasMessage.RequestedCloseServerDialog(),
							},
						}),
					model.move !== null &&
						MoveDatabaseDialog(h, {
							key: `move-${model.move.serviceId}`,
							props: model.move,
							onEmit: {
								RequestedClose: () => ProjectCanvasMessage.RequestedCloseMove(),
							},
						}),
					model.deletion !== null &&
						DeleteServiceDialog(h, {
							key: `delete-${model.deletion.id}`,
							props: model.deletion,
							onEmit: {
								RequestedClose: () =>
									ProjectCanvasMessage.RequestedCloseDelete(),
							},
						}),
				);
			},
		});
	},
});

export const ProjectCanvas = ProjectCanvasNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(
			WatchSession.layer,
			WatchProject.layer,
			WatchServers.layer,
			SearchRepos.layer,
			DeployRepo.layer,
			AddDatabase.layer,
			SetPlacement.layer,
			MoveService.layer,
			RemoveImport.layer,
			RestoreService.layer,
			CancelMove.layer,
			ListHostOffers.layer,
			WatchDeletedServices.layer,
			Redeploy.layer,
			RenameServer.layer,
		),
	),
);
