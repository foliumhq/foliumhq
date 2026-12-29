import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Input } from "effect/ui/kit";
import { Plus, Search } from "lucide";
import { findProjects } from "#projects/components/find-projects";
import { ProjectTile } from "#projects/components/project-tile";
import { ServersButton } from "#projects/components/servers-button";
import { WorkspaceBar } from "#projects/components/workspace-bar";
import { WatchProjects } from "#projects/queries/watch-projects";
import { AppRoute } from "#routes";
import { AddServerDialog } from "#servers/components/add-server-dialog";
import { WatchServers } from "#servers/queries/watch-servers";
import { SignIn } from "#session/components/sign-in";
import { WatchSession } from "#session/queries/watch-session";
import { NotFoundPage } from "../not-found-page";

const Navigation = Router.navigable(AppRoute);

const OrganizationPageMessage = UiSchema.TaggedEnum({
	ChangedProjects: {},
	UpdatedSearch: { search: Schema.String },
	ClickedServers: {},
	RequestedCloseServers: {},
});

const OrganizationPageNoDeps = Html.component({
	name: "OrganizationPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		search: Schema.String,
		isServersOpen: Schema.Boolean,
	}),
	message: OrganizationPageMessage,
	queries: {
		session: { query: WatchSession, args: () => ({}) },
		projects: {
			query: WatchProjects,
			args: ({ props }) => ({ organizationId: props.id }),
			onChange: () => OrganizationPageMessage.ChangedProjects(),
		},
		servers: {
			query: WatchServers,
			args: ({ props }) => ({ organizationId: props.id }),
		},
	},
}).make({
	init: () => ({ search: "", isServersOpen: false }),
	update: {
		ChangedProjects: ($) => {
			const { projects } = $.queries;
			const isEmpty =
				AsyncResult.isSuccess(projects) && projects.value.length === 0;
			return isEmpty
				? $.run(
						Navigation.NewProject.replace({
							params: { id: $.props.id },
						}).pipe(Command.asNoop),
					)
				: $.model;
		},
		UpdatedSearch: ($, { search }) => $.evolve({ search }),
		ClickedServers: ($) => $.evolve({ isServersOpen: true }),
		RequestedCloseServers: ($) => $.evolve({ isServersOpen: false }),
	},
	head: () => [
		Head.title("Projects | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h, { search, isServersOpen }) => {
		const organizationId = h.props.id;
		const organization = AsyncResult.isSuccess(h.queries.session)
			? h.queries.session.value.organizations.find(
					({ id }) => id === organizationId,
				)
			: undefined;
		const servers = AsyncResult.isSuccess(h.queries.servers)
			? h.queries.servers.value
			: [];

		return AsyncResult.builder(h.queries.projects)
			.onErrorTag("NotFound", () => NotFoundPage(h, { key: "missing" }))
			.onErrorTag("Unauthorized", () =>
				SignIn(h, {
					key: "sign-in",
					props: {
						callbackUrl: AppRoute.Organization.href({
							params: { id: organizationId },
						}),
					},
				}),
			)
			.onSuccess((projects) => {
				const isLarge = projects.length > 9;
				const matches = findProjects(projects, search).toSorted(
					(a, b) =>
						Number(b.status === "failed") - Number(a.status === "failed"),
				);

				return h.main
					.class("workspace")
					.attr("data-stage", "open")
					.children(
						WorkspaceBar(h, {
							organization: organization ?? null,
							isLinked: false,
							title: [],
							actions: [
								ServersButton(h, {
									serverCount: servers.length,
									onPress: OrganizationPageMessage.ClickedServers(),
								}),
								ButtonLink(h, {
									variant: "outline",
									size: "sm",
									href: AppRoute.NewProject.href({
										params: { id: organizationId },
									}),
								}).children(Icon(h, { icon: Plus }), "New project"),
							],
						}),
						h.div.class("workspace-body").children(
							h.section
								.class("projects", isLarge && "large")
								.attr("aria-labelledby", "projects-title")
								.children(
									h.div.class("projects-head").children(
										h.h1.id("projects-title").children("Projects"),
										isLarge &&
											h.label.class("projects-search").children(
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
														OrganizationPageMessage.UpdatedSearch({
															search: value,
														}),
												}),
											),
									),
									h.div
										.class("projects-grid")
										.children(
											matches.map((project) => ProjectTile(h, { project })),
										),
									matches.length === 0 &&
										h.p.class("projects-empty").children("No project matches."),
								),
						),
						isServersOpen &&
							AddServerDialog(h, {
								key: "servers",
								props: { organizationId },
								onEmit: {
									RequestedClose: () =>
										OrganizationPageMessage.RequestedCloseServers(),
								},
							}),
					);
			})
			.orElse(() =>
				h.main
					.class("workspace")
					.attrs({ "data-stage": "open", "aria-busy": "true" }),
			);
	},
});

export const OrganizationPage = OrganizationPageNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(WatchSession.layer, WatchProjects.layer, WatchServers.layer),
	),
);
