import { Manage, WorkspaceSnapshot } from "@foliumhq/protocol/deployment";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronRight, LogOut, Pencil } from "lucide";
import { Secret } from "./auth";
import { ManageWorkspace } from "./deployments/commands/manage-workspace";
import { Form, ProjectEditor } from "./project-editor";
import { ProjectList } from "./project-list";
import { DashboardRoute, Navigation } from "./routes";
import { Workspace } from "./workspace";

const Message = UiSchema.TaggedEnum({
	Open: {
		form: Form,
		name: Schema.String,
		serverId: Schema.NullOr(Schema.String),
	},
	Close: {},
	TypedName: { name: Schema.String },

	Submit: {},
	Saved: { id: Schema.String, token: Schema.NullOr(Secret) },
	Failed: { error: Schema.String },
	SignOut: {},
});
const Events = UiSchema.TaggedEnum({ SignedOut: {} });
function initial() {
	return { form: null, name: "", serverId: null, token: null, error: "" };
}

const Page = Html.component({
	name: "Projects",
	props: Schema.Struct({
		snapshot: WorkspaceSnapshot,
		route: DashboardRoute,
		email: Schema.String,
		waiting: Schema.Boolean,
		error: Schema.String,
	}),
	model: Schema.Struct({
		form: Schema.NullOr(Form),
		name: Schema.String,
		serverId: Schema.NullOr(Schema.String),
		token: Schema.NullOr(Secret),
		error: Schema.String,
	}),
	restore: false,
	message: Message,
	events: Events,
}).make({
	init: initial,
	update: {
		Open: ($, { form, name, serverId }) =>
			$.evolve({ form, name, serverId, error: "" }),
		Close: initial,
		TypedName: ($, { name }) => $.evolve({ name }),
		SignOut: ($) => $.emit(Events.SignedOut()),
		Submit: ($) => {
			const { form, serverId } = $.model;
			const { snapshot, route } = $.props;
			const projectId = route._tag === "Project" ? route.params.id : null;
			const name = $.model.name.trim();
			const save = (action: Manage) => {
				if (!Schema.is(Manage)(action))
					return $.evolve({ error: "Enter a name up to 64 characters." });
				return $.run(
					ManageWorkspace.make({ workspaceId: snapshot.id, action }).pipe(
						Command.match({
							onSuccess: ({ id, token }) => Message.Saved({ id, token }),
							onFailure: (error) => Message.Failed({ error }),
						}),
					),
				);
			};
			if (form === "Create") return save({ _tag: "CreateProject", name });
			if (form === "Rename" && projectId)
				return save({ _tag: "RenameProject", name, projectId });
			if (form === "Rotate" && serverId)
				return save({ _tag: "RotateToken", serverId });
			if (form === "Connect") return save({ _tag: "ConnectServer", name });
			return $.model;
		},
		Saved: ($, { id, token }) => {
			if ($.model.form === "Create")
				return $.evolve(initial()).run(
					Navigation.Project.push({ params: { id } }).pipe(Command.asNoop),
				);
			return $.evolve({ ...initial(), token });
		},
		Failed: ($, { error }) => $.evolve({ error }),
	},
	view: (h, { form, name, token, error }) => {
		const { route, snapshot, email, waiting } = h.props;
		const { servers, projects, services } = snapshot;
		const project =
			route._tag === "Project"
				? projects.find((p) => p.id === route.params.id)
				: undefined;
		const connect = Message.Open({ form: "Connect", name: "", serverId: null });
		const saving = h.isRunning(ManageWorkspace);
		const disabled = waiting || saving;
		const home = DashboardRoute.Projects.href();
		return h.div.class("workspace").children(
			h.header
				.class("flex items-center gap-2 border-b bg-panel px-4 py-3")
				.children(
					h.a
						.class("flex shrink-0 items-center gap-3 font-medium")
						.attr("href", home)
						.children(
							h.img.attrs({
								src: "/assets/folium.svg",
								alt: "",
								width: "22",
								height: "22",
							}),
							project
								? h.span.class("sr-only sm:not-sr-only").children("Projects")
								: "Folium",
						),
					project &&
						Icon(h, {
							icon: ChevronRight,
							class: "size-4 shrink-0 text-muted-foreground",
						}),
					project &&
						h.h1
							.class("truncate font-medium")
							.attr("title", project.name)
							.children(project.name),
					project &&
						Button(h, {
							size: "icon",
							variant: "ghost",
							disabled,
							onPress: Message.Open({
								form: "Rename",
								name: project.name,
								serverId: null,
							}),
						})
							.attr("aria-label", "Rename project")
							.children(Icon(h, { icon: Pencil, class: "size-3.5" })),
					h.div.class("ml-auto"),
					project &&
						Button(h, {
							variant: "outline",
							size: "sm",
							disabled,
							onPress: connect,
						}).children("Connect server"),
					h.span
						.class(
							project
								? "hidden truncate border-l pl-3 text-muted-foreground sm:block"
								: "truncate text-muted-foreground",
						)
						.children(email),
					Button(h, {
						variant: "ghost",
						size: "icon",
						onPress: Message.SignOut(),
					})
						.attrs({ "aria-label": "Sign out", title: "Sign out" })
						.children(Icon(h, { icon: LogOut, class: "size-4" })),
				),
			route._tag === "Projects" &&
				ProjectList(h, {
					projects,
					servers,
					disabled,
					onCreate: Message.Open({
						form: "Create",
						name: "",
						serverId: null,
					}),
					onConnect: connect,
					onRotate: ({ id, name }) =>
						Message.Open({ form: "Rotate", name, serverId: id }),
				}),
			project &&
				Workspace(h, {
					key: project.id,
					props: {
						projectId: project.id,
						services,
						waiting,
						servers,
					},
					onEmit: { RequestedServer: () => connect },
				}),
			route._tag !== "Projects" &&
				!project &&
				h.main
					.class("grid place-content-center gap-3 text-center")
					.children(
						h.h1("Project not found"),
						h.a.class("underline").attr("href", home).children("All projects"),
					),
			(waiting || h.props.error) &&
				h.p
					.class(
						"fixed bottom-4 left-1/2 -translate-x-1/2 rounded-md border bg-panel px-3 py-2",
					)
					.children(h.props.error || "Reconnecting…"),
			(form || token) &&
				ProjectEditor(h, {
					form,
					name,
					token,
					error,
					saving,
					disabled,
					onName: (name) => Message.TypedName({ name }),

					onClose: Message.Close(),
					onSubmit: Message.Submit(),
				}),
		);
	},
});
export const Projects = Page.pipe(Component.provide(ManageWorkspace.layer));
