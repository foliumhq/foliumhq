import { Project, ProjectName } from "@foliumhq/api/project";
import { Icon } from "@foliumhq/ui/components/icon";
import { Layer, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Input, Popover } from "effect/ui/kit";
import {
	Check,
	ChevronsUpDown,
	LayoutGrid,
	Pencil,
	Plus,
	Search,
	Trash2,
} from "lucide";
import { AppRoute } from "#routes";
import { RenameProject } from "../commands/rename-project";
import { WatchProjects } from "../queries/watch-projects";
import { DeleteProjectDialog } from "./delete-project-dialog";
import { findProjects } from "./find-projects";
import { ProjectDot } from "./project-dot";

const Navigation = Router.navigable(AppRoute);

const NameRef = Html.ref("ProjectName", "input");

const ProjectMenuMessage = UiSchema.TaggedEnum({
	RequestedOpenMenu: {},
	RequestedCloseMenu: {},
	UpdatedSearch: { search: Schema.String },
	SubmittedSearch: {},
	ClickedRename: {},
	UpdatedName: { name: Schema.String },
	SubmittedName: {},
	CancelledRename: {},
	SucceededRenameProject: {},
	FailedRenameProject: { reason: Schema.String },
	ClickedDelete: {},
	RequestedCloseDialog: {},
	DeletedProject: {},
});

const Mode = Schema.Literals(["closed", "menu", "rename", "delete"]);
type Mode = typeof Mode.Type;

const ProjectMenuEvents = UiSchema.TaggedEnum({
	ChangedMode: { mode: Mode },
	FailedRename: { reason: Schema.String },
});

const ProjectMenuNoDeps = Html.component({
	name: "ProjectMenu",
	props: Schema.Struct({ project: Project }),
	model: Schema.Struct({
		mode: Mode,
		search: Schema.String,
		name: Schema.String,
	}),
	message: ProjectMenuMessage,
	events: ProjectMenuEvents,
	queries: {
		projects: {
			query: WatchProjects,
			args: ({ props }) => ({ organizationId: props.project.organizationId }),
		},
	},
}).make({
	init: () => ({ mode: "closed" as const, search: "", name: "" }),
	update: ($, message) => {
		const { model, props } = $;
		const { project } = props;
		const projects = AsyncResult.isSuccess($.queries.projects)
			? $.queries.projects.value
			: [];

		const setMode = (mode: Mode) =>
			$.evolve({ mode, search: "", name: project.name }).emit(
				ProjectMenuEvents.ChangedMode({ mode }),
			);

		return ProjectMenuMessage.match(message, {
			RequestedOpenMenu: () => setMode("menu"),
			RequestedCloseMenu: () =>
				model.mode === "menu" ? setMode("closed") : model,
			UpdatedSearch: ({ search }) => $.evolve({ search }),
			SubmittedSearch: () => {
				const [match] = findProjects(projects, model.search);
				return match === undefined
					? model
					: setMode("closed").run(
							Navigation.Project.push({ params: { id: match.id } }).pipe(
								Command.asNoop,
							),
						);
			},
			ClickedRename: () =>
				setMode("rename").run(
					HtmlCommand.Focus.make({ ref: NameRef }).pipe(Command.asNoop),
				),
			UpdatedName: ({ name }) => $.evolve({ name }),
			SubmittedName: () => {
				if (model.mode !== "rename") return model;
				const closed = setMode("closed");
				const name = Schema.decodeOption(ProjectName)(model.name.trim());
				if (Option.isNone(name) || name.value === project.name) return closed;
				return closed.run(
					RenameProject.make({ projectId: project.id, name: name.value }).pipe(
						Command.match({
							onSuccess: () => ProjectMenuMessage.SucceededRenameProject(),
							onFailure: (error) =>
								ProjectMenuMessage.FailedRenameProject({
									reason:
										error._tag === "Unavailable"
											? error.message
											: "Couldn’t reach Folium. Try again.",
								}),
						}),
					),
				);
			},
			CancelledRename: () => setMode("closed"),
			SucceededRenameProject: () => model,
			FailedRenameProject: ({ reason }) =>
				$.emit(ProjectMenuEvents.FailedRename({ reason })),
			ClickedDelete: () => setMode("delete"),
			RequestedCloseDialog: () => setMode("closed"),
			DeletedProject: () =>
				$.run(
					Navigation.Organization.replace({
						params: { id: project.organizationId },
					}).pipe(Command.asNoop),
				),
		});
	},
	view: (h, { mode, search, name }) => {
		const { project } = h.props;
		const projects = AsyncResult.isSuccess(h.queries.projects)
			? h.queries.projects.value
			: [];
		const matches = findProjects(projects, search);

		if (mode === "rename") {
			return h.form
				.key("rename")
				.class("project-rename")
				.on("submit", ProjectMenuMessage.SubmittedName())
				.children(
					h.input
						.ref(NameRef)
						.attrs({
							"aria-label": "Project name",
							autocomplete: "off",
							maxlength: "60",
						})
						.value(name)
						.on("input", ({ value }) =>
							ProjectMenuMessage.UpdatedName({ name: value }),
						)
						.on("blur", ProjectMenuMessage.SubmittedName())
						.on("keydown", ({ key }) =>
							key === "Escape"
								? ProjectMenuMessage.CancelledRename()
								: undefined,
						),
				);
		}

		return h.div
			.key("menu")
			.class("contents")
			.children(
				Popover(h, {
					key: "popover",
					props: { open: mode === "menu", align: "start", sideOffset: 6 },
					onEmit: {
						RequestedOpen: () => ProjectMenuMessage.RequestedOpenMenu(),
						RequestedClose: () => ProjectMenuMessage.RequestedCloseMenu(),
						Settled: () => undefined,
					},
					view: (popover) =>
						h.div.class("contents").children(
							popover
								.trigger({ element: h.button.class("project-switch") })
								.children(
									h.span(project.name),
									Icon(h, { icon: ChevronsUpDown }),
								),
							popover.portal(h.div)?.children(
								popover.positioner(h.div).children(
									popover
										.popup(h.div.class("project-menu"))
										.attr("aria-label", "Projects")
										.children(
											projects.length > 8 &&
												h.form
													.class("menu-search")
													.on("submit", ProjectMenuMessage.SubmittedSearch())
													.children(
														Icon(h, { icon: Search }),
														Input(h, {
															element: h.input.attrs({
																type: "search",
																"aria-label": "Find a project",
																placeholder: "Find a project",
																autocomplete: "off",
															}),
															props: { value: search },
															onUpdate: ({ value }) =>
																ProjectMenuMessage.UpdatedSearch({
																	search: value,
																}),
														}),
													),
											h.div.class("menu-projects").children(
												matches.map(({ id, name, status, detail }) =>
													h.a
														.key(id)
														.class("menu-row")
														.attrs({
															href: AppRoute.Project.href({ params: { id } }),
															"aria-current":
																id === project.id ? "page" : undefined,
														})
														.on(
															"click",
															ProjectMenuMessage.RequestedCloseMenu(),
														)
														.children(
															ProjectDot(h, { status }),
															h.span(name),
															id === project.id
																? Icon(h, { icon: Check, class: "ml-auto" })
																: h.small(detail),
														),
												),
												matches.length === 0 &&
													h.p
														.class("menu-empty")
														.children("No project matches."),
											),
											h.div.class("menu-actions").children(
												h.a
													.class("menu-row")
													.attr(
														"href",
														AppRoute.Organization.href({
															params: { id: project.organizationId },
														}),
													)
													.children(
														Icon(h, { icon: LayoutGrid }),
														"All projects",
													),
												h.a
													.class("menu-row")
													.attr(
														"href",
														AppRoute.NewProject.href({
															params: { id: project.organizationId },
														}),
													)
													.children(Icon(h, { icon: Plus }), "New project"),
											),
											h.div.class("menu-actions").children(
												h.button
													.class("menu-row")
													.attr("type", "button")
													.on("click", ProjectMenuMessage.ClickedRename())
													.children(
														Icon(h, { icon: Pencil }),
														h.span(`Rename ${project.name}`),
													),
												h.button
													.class("menu-row")
													.attr("type", "button")
													.on("click", ProjectMenuMessage.ClickedDelete())
													.children(
														Icon(h, { icon: Trash2 }),
														h.span(`Delete ${project.name}`),
													),
											),
										),
								),
							),
						),
				}),
				mode === "delete" &&
					DeleteProjectDialog(h, {
						key: "delete",
						props: { project },
						onEmit: {
							RequestedClose: () => ProjectMenuMessage.RequestedCloseDialog(),
							Deleted: () => ProjectMenuMessage.DeletedProject(),
						},
					}),
			);
	},
});

export const ProjectMenu = ProjectMenuNoDeps.pipe(
	Component.provide(Layer.merge(WatchProjects.layer, RenameProject.layer)),
);
