import {
	Change,
	Environment,
	Position,
	Service,
	WorkspaceSnapshot,
} from "@foliumhq/protocol/deployment";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { FlowPane, FlowViewport } from "@foliumhq/ui/flow/flow";
import { FitFlow, ZoomFlow } from "@foliumhq/ui/flow/flow-commands";
import { FlowControls } from "@foliumhq/ui/flow/flow-controls";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Plus } from "lucide";
import { ChangeEnvironment } from "./deployments/commands/change-environment";
import { ServiceCard } from "./service-card";
import { Editor, ServiceEditor, serviceName } from "./service-editor";

const Message = UiSchema.TaggedEnum({
	ClickedAdd: {},
	ClickedEdit: { service: Service },
	ClosedEditor: {},
	RequestedRemove: {},
	SelectedServer: { serverId: Schema.String },
	TypedName: { name: Schema.String },
	TypedImage: { image: Schema.String },
	TypedPort: { port: Schema.String },
	Submitted: {},
	Changed: { change: Change },
	Saved: {},
	Failed: { error: Schema.String },
	ClickedConnect: {},
	Moved: { id: Schema.String, ...Position.fields },
	Dropped: { id: Schema.String, ...Position.fields },
	MoveFinished: { id: Schema.String, error: Schema.String },
	Zoomed: { factor: Schema.Finite },
	Fitted: {},
	Resized: { compact: Schema.Boolean },
});
const Events = UiSchema.TaggedEnum({ RequestedServer: {} });
const FlowRef = Html.ref("Workspace", "div");

const Canvas = Html.component({
	name: "Workspace",
	props: Schema.Struct({
		services: Environment,
		projectId: Schema.String,
		servers: WorkspaceSnapshot.fields.servers,
		waiting: Schema.Boolean,
	}),
	model: Schema.Struct({
		editor: Schema.NullOr(Editor),
		error: Schema.String,
		positions: Schema.Record(Schema.String, Position),
		compact: Schema.Boolean,
	}),
	restore: false,
	message: Message,
	events: Events,
}).make({
	init: () => ({ editor: null, error: "", positions: {}, compact: false }),
	subscriptions: () => [
		HtmlSubscription.onMediaQuery("(max-width: 700px)", (compact) =>
			Message.Resized({ compact }),
		),
	],
	update: ($, message) => {
		const { model, props } = $;
		const { editor } = model;
		const defaultServer =
			props.servers.length === 1 ? (props.servers[0]?.id ?? null) : null;
		const save = (change: Change) => {
			if (props.waiting) return model;
			if (!Schema.is(Change)(change))
				return $.evolve({ error: "Check the image, port and service name." });
			return $.evolve({ error: "" }).run(
				ChangeEnvironment.make({ projectId: props.projectId, change }).pipe(
					Command.match({
						onSuccess: () => Message.Saved(),
						onFailure: (error) => Message.Failed({ error }),
					}),
				),
			);
		};
		return Message.match(message, {
			ClickedAdd: () =>
				$.evolve({
					editor: {
						name: "",
						image: "",
						port: "80",
						serverId: defaultServer,
						target: null,
						removing: false,
					},
					error: "",
				}),
			ClickedEdit: ({ service }) => {
				const application = service.staged ?? service.desired;
				if (!application) return model;
				return $.evolve({
					editor: {
						name: service.name,
						image: application.image,
						port: String(application.port),
						serverId: application.serverId ?? defaultServer,
						target: { id: service.id, version: service.version },
						removing: false,
					},
					error: "",
				});
			},
			RequestedRemove: () =>
				editor
					? $.evolve({ editor: { ...editor, removing: true }, error: "" })
					: model,
			ClosedEditor: () => $.evolve({ editor: null, error: "" }),
			SelectedServer: ({ serverId }) =>
				editor ? $.evolve({ editor: { ...editor, serverId } }) : model,
			TypedName: ({ name }) =>
				editor ? $.evolve({ editor: { ...editor, name } }) : model,
			TypedImage: ({ image }) =>
				editor ? $.evolve({ editor: { ...editor, image } }) : model,
			TypedPort: ({ port }) =>
				editor ? $.evolve({ editor: { ...editor, port } }) : model,
			Submitted: () => {
				if (!editor) return model;
				if (editor.target && editor.removing)
					return save({ _tag: "Remove", ...editor.target });
				const application = {
					image: editor.image.trim(),
					port: Number(editor.port),
					serverId: editor.serverId,
				};
				if (editor.target)
					return save({ _tag: "Stage", ...editor.target, application });
				return save({
					_tag: "Add",
					name: editor.name.trim() || serviceName(editor.image, props.services),
					application,
				});
			},
			Changed: ({ change }) => save(change),
			Saved: () => $.evolve({ editor: null, error: "" }),
			Failed: ({ error }) => $.evolve({ error }),
			ClickedConnect: () => $.emit(Events.RequestedServer()),
			Moved: ({ id, x, y }) =>
				$.evolve({ positions: { ...model.positions, [id]: { x, y } } }),
			Dropped: ({ id, x, y }) =>
				$.run(
					ChangeEnvironment.make({
						projectId: props.projectId,
						change: { _tag: "Move", id, position: { x, y } },
					}).pipe(
						Command.match({
							onSuccess: () => Message.MoveFinished({ id, error: "" }),
							onFailure: (error) => Message.MoveFinished({ id, error }),
						}),
					),
				),
			MoveFinished: ({ id, error }) => {
				const positions = { ...model.positions };
				delete positions[id];
				return $.evolve({ positions, error });
			},
			Zoomed: ({ factor }) =>
				$.run(ZoomFlow.make({ ref: FlowRef, factor }).pipe(Command.asNoop)),
			Fitted: () => $.run(FitFlow.make({ ref: FlowRef }).pipe(Command.asNoop)),
			Resized: ({ compact }) => $.evolve({ compact }),
		});
	},
	view: (h, { editor, positions, compact, error }) => {
		const { services, waiting, servers } = h.props;
		const serverNames = new Map(
			servers.map((server) => [server.id, server.name]),
		);
		const disabled = waiting || h.isRunning(ChangeEnvironment);
		const target = editor?.target;
		const editing = services.find((s) => s.id === target?.id);
		const stale = target && editing?.version !== target.version;
		const columns = compact
			? 1
			: Math.min(3, Math.ceil(Math.sqrt(services.length)));
		const rowHeight = services.some(
			(service) => service.staged && service.desired,
		)
			? 320
			: 212;
		const cards = services.map((service, index) => {
			const { id, desired, staged } = service;
			const node = {
				id,
				width: 294,
				height: (desired ? 138 : 48) + (staged ? 135 : 0),
				x: (index % columns) * 334,
				y: Math.floor(index / columns) * rowHeight,
				...service.position,
				...positions[id],
			};
			return { service, node };
		});
		return h.main.class("relative min-h-0").children(
			services.length > 0 &&
				Button(h, {
					size: "sm",
					class: "absolute right-4 top-4 z-10",
					disabled,
					onPress: Message.ClickedAdd(),
				}).children(Icon(h, { icon: Plus, class: "size-4" }), "Add service"),
			services.length === 0
				? h.div
						.class("flow-pane grid place-items-center")
						.attr("data-interaction", "locked")
						.children(
							Button(h, {
								variant: "outline",
								disabled,
								onPress: Message.ClickedAdd(),
								class: "bg-panel",
							}).children(
								Icon(h, { icon: Plus, class: "size-4" }),
								"Add service",
							),
						)
				: FlowPane(h, {
						nodes: cards.map(({ node }) => node),
						layout: `${columns}-${services.length}`,
						interaction: "full",
						isDraggable: !waiting,
						animateLayout: false,
						onEvent: ({ _tag, id, x, y }) =>
							_tag === "Dropped"
								? Message.Dropped({ id, x, y })
								: Message.Moved({ id, x, y }),
					})
						.key("canvas")
						.ref(FlowRef)
						.children(
							FlowViewport(h).children(
								cards.map(({ service, node }) => {
									const { id, version } = service;
									return ServiceCard(h, {
										service,
										node,
										disabled,
										serverNames,
										onConnect: Message.ClickedConnect(),
										onEdit: Message.ClickedEdit({ service }),
										onDiscard: Message.Changed({
											change: { _tag: "Discard", id, version },
										}),
										onDeploy: Message.Changed({
											change: { _tag: "Deploy", id, version },
										}),
									});
								}),
							),
							FlowControls(h, {
								onFit: Message.Fitted(),
								onZoomIn: Message.Zoomed({ factor: 1.25 }),
								onZoomOut: Message.Zoomed({ factor: 0.8 }),
							}),
						),
			!editor &&
				error &&
				h.p
					.class(
						"absolute inset-x-0 top-3 mx-auto w-fit rounded-md border bg-panel px-3 py-2",
					)
					.attr("role", "alert")
					.children(error),
			editor &&
				ServiceEditor(h, {
					editor,
					servers,
					onServer: (serverId) => Message.SelectedServer({ serverId }),
					suggestedName: serviceName(editor.image, services),
					disabled: disabled || Boolean(stale),
					error: stale
						? "This service changed. Reopen it to see the latest version."
						: error,
					onClose: Message.ClosedEditor(),
					onName: (name) => Message.TypedName({ name }),
					onImage: (image) => Message.TypedImage({ image }),
					onPort: (port) => Message.TypedPort({ port }),
					canRemove: Boolean(editing?.desired),
					onRemove: Message.RequestedRemove(),
					onSubmit: Message.Submitted(),
				}),
		);
	},
});
export const Workspace = Canvas.pipe(
	Component.provide(ChangeEnvironment.layer),
);
