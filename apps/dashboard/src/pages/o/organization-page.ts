import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Input } from "effect/ui/kit";
import { Plus, Search } from "lucide";
import {
	ReadLastOrganization,
	SaveLastOrganization,
} from "#organizations/commands/last-organization";
import { OrganizationMenu } from "#organizations/components/organization-menu";
import { findProjects } from "#projects/components/find-projects";
import { ProjectTile } from "#projects/components/project-tile";
import { ServersButton } from "#projects/components/servers-button";
import { WorkspaceBar } from "#projects/components/workspace-bar";
import { WorkspaceNotice } from "#projects/components/workspace-notice";
import { WatchProjects } from "#projects/queries/watch-projects";
import { AppRoute } from "#routes";
import { RenameServer } from "#servers/commands/rename-server";
import { AddServerDialog } from "#servers/components/add-server-dialog";
import { WatchServers } from "#servers/queries/watch-servers";
import { SignIn } from "#session/components/sign-in";
import { WatchSession } from "#session/queries/watch-session";
import { NotFoundPage } from "../not-found-page";

const Navigation = Router.navigable(AppRoute);

const OrganizationPageMessage = UiSchema.TaggedEnum({
	ChangedSession: {},
	CompletedReadLastOrganization: { lastId: Schema.NullOr(Schema.String) },
	UpdatedSearch: { search: Schema.String },
	ClickedServers: {},
	RequestedCloseServers: {},
	StartedRenameServer: {},
	RequestedRenameServer: { serverId: Schema.String, name: Schema.String },
	SucceededRenameServer: {},
	FailedRenameServer: { reason: Schema.String },
	StartedRenameOrganization: {},
	FailedRenameOrganization: { reason: Schema.String },
	ClickedDismissNotice: {},
});

const OrganizationPageNoDeps = Html.component({
	name: "OrganizationPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		wasMember: Schema.Boolean,
		isStranger: Schema.Boolean,
		search: Schema.String,
		isServersOpen: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: OrganizationPageMessage,
	queries: {
		session: {
			query: WatchSession,
			args: () => ({}),
			onChange: () => OrganizationPageMessage.ChangedSession(),
		},
		projects: {
			query: WatchProjects,
			args: ({ props }) => ({ organizationId: props.id }),
		},
		servers: {
			query: WatchServers,
			args: ({ props }) => ({ organizationId: props.id }),
		},
	},
}).make({
	init: () => ({
		wasMember: false,
		isStranger: false,
		search: "",
		isServersOpen: false,
		error: null,
	}),
	update: {
		ChangedSession: ($) => {
			const { session } = $.queries;
			if (!AsyncResult.isSuccess(session)) return $.model;
			const isMember = session.value.organizations.some(
				({ id }) => id === $.props.id,
			);
			return isMember
				? $.evolve({ wasMember: true }).run(
						SaveLastOrganization.make({ organizationId: $.props.id }).pipe(
							Command.asNoop,
						),
					)
				: $.run(
						ReadLastOrganization.make({}).pipe(
							Command.map((lastId) =>
								OrganizationPageMessage.CompletedReadLastOrganization({
									lastId,
								}),
							),
						),
					);
		},
		CompletedReadLastOrganization: ($, { lastId }) =>
			$.model.wasMember || lastId === $.props.id
				? $.run(Navigation.App.replace().pipe(Command.asNoop))
				: $.evolve({ isStranger: true }),
		UpdatedSearch: ($, { search }) => $.evolve({ search }),
		ClickedServers: ($) => $.evolve({ isServersOpen: true, error: null }),
		RequestedCloseServers: ($) => $.evolve({ isServersOpen: false }),
		StartedRenameServer: ($) => $.evolve({ error: null }),
		RequestedRenameServer: ($, { serverId, name }) =>
			$.evolve({ error: null }).run(
				RenameServer.make({
					organizationId: $.props.id,
					serverId,
					name,
				}).pipe(
					Command.match({
						onSuccess: () => OrganizationPageMessage.SucceededRenameServer(),
						onFailure: (error) =>
							OrganizationPageMessage.FailedRenameServer({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			),
		SucceededRenameServer: ($) => $.model,
		FailedRenameServer: ($, { reason }) => $.evolve({ error: reason }),
		StartedRenameOrganization: ($) => $.evolve({ error: null }),
		FailedRenameOrganization: ($, { reason }) => $.evolve({ error: reason }),
		ClickedDismissNotice: ($) => $.evolve({ error: null }),
	},
	head: () => [
		Head.title("Projects | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h, { isStranger, search, isServersOpen, error }) => {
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
			.onErrorTag("NotFound", () =>
				isStranger
					? NotFoundPage(h, { key: "missing" })
					: h.main.attr("aria-busy", "true"),
			)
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
							organization: null,
							isLinked: false,
							title: [
								organization !== undefined &&
									OrganizationMenu(h, {
										key: "organization",
										props: { organization },
										onEmit: {
											StartedRename: () =>
												OrganizationPageMessage.StartedRenameOrganization(),
											FailedRename: ({ reason }) =>
												OrganizationPageMessage.FailedRenameOrganization({
													reason,
												}),
										},
									}),
							],
							actions: [
								ServersButton(h, {
									serverCount: servers.length,
									onPress: OrganizationPageMessage.ClickedServers(),
								}),
							],
						}),
						h.div.class("workspace-body").children(
							error !== null &&
								WorkspaceNotice(h, {
									notice: error,
									onDismiss: OrganizationPageMessage.ClickedDismissNotice(),
								}),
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
										ButtonLink(h, {
											variant: "outline",
											size: "sm",
											href: AppRoute.NewProject.href({
												params: { id: organizationId },
											}),
										}).children(Icon(h, { icon: Plus }), "New project"),
									),
									h.div
										.class("projects-grid")
										.children(
											matches.map((project) => ProjectTile(h, { project })),
										),
									projects.length === 0 &&
										h.div.class("projects-none").children(
											"No projects yet",
											ButtonLink(h, {
												size: "sm",
												href: AppRoute.NewProject.href({
													params: { id: organizationId },
												}),
											}).children("Deploy a repo"),
										),
									projects.length > 0 &&
										matches.length === 0 &&
										h.p.class("projects-empty").children("No project matches."),
								),
						),
						isServersOpen &&
							AddServerDialog(h, {
								key: "servers",
								props: { organizationId, renameError: error },
								onEmit: {
									StartedRename: () =>
										OrganizationPageMessage.StartedRenameServer(),
									RequestedRename: ({ serverId, name }) =>
										OrganizationPageMessage.RequestedRenameServer({
											serverId,
											name,
										}),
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
		Layer.mergeAll(
			WatchSession.layer,
			WatchProjects.layer,
			WatchServers.layer,
			RenameServer.layer,
		),
	),
);
