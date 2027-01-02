import type { Service } from "@foliumhq/api/project";
import { buttonVariants } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon, type IconNode } from "@foliumhq/ui/components/icon";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Popover } from "effect/ui/kit";
import { ArrowLeft, Blocks, Database, Table2, Terminal, Users } from "lucide";
import { Connect } from "#databases/components/connect";
import { DatabaseUsers } from "#databases/components/database-users";
import { Extensions } from "#databases/components/extensions";
import { QueryConsole } from "#databases/components/query-console";
import { OpenedTable } from "#databases/editor/attach-editor";
import { ListTables } from "#databases/queries/list-tables";
import { WorkspaceBar } from "#projects/components/workspace-bar";
import { WatchProject } from "#projects/queries/watch-project";
import { AppRoute } from "#routes";
import { SignIn } from "#session/components/sign-in";
import { WatchSession } from "#session/queries/watch-session";
import { NotFoundPage } from "../not-found-page";

const Section = Schema.Literals(["query", "users", "extensions"]);
type Section = typeof Section.Type;

const sections: Record<Section, { label: string; icon: IconNode }> = {
	query: { label: "Query", icon: Terminal },
	users: { label: "Users", icon: Users },
	extensions: { label: "Extensions", icon: Blocks },
};

const getEngine = ({ source }: Service) =>
	source._tag === "Database" ? source.engine : null;

const DatabasePageMessage = UiSchema.TaggedEnum({
	ClickedTable: { reference: Schema.String },
	ClickedSection: { section: Section },
	ChangedConnect: { isOpen: Schema.Boolean },
});

const DatabasePageNoDeps = Html.component({
	name: "DatabasePage",
	props: Schema.Struct({ projectId: Schema.String, serviceId: Schema.String }),
	model: Schema.Struct({
		section: Section,
		opened: Schema.NullOr(OpenedTable),
		isConnectOpen: Schema.Boolean,
	}),
	message: DatabasePageMessage,
	queries: {
		session: { query: WatchSession, args: () => ({}) },
		project: {
			query: WatchProject,
			args: ({ props: { projectId } }) => ({ projectId }),
		},
		tables: {
			query: ListTables,
			args: ({ props: { serviceId }, queries: { project } }) => {
				const service = AsyncResult.isSuccess(project)
					? project.value.services.find(({ id }) => id === serviceId)
					: undefined;
				return service !== undefined && getEngine(service) === "postgres"
					? { serviceId }
					: undefined;
			},
		},
	},
}).make({
	init: () => ({
		section: "query" as const,
		opened: null,
		isConnectOpen: false,
	}),
	update: {
		ClickedTable: ($, { reference }) =>
			$.evolve({
				section: "query" as const,
				opened: { reference, clicks: ($.model.opened?.clicks ?? 0) + 1 },
			}),
		ClickedSection: ($, { section }) => $.evolve({ section }),
		ChangedConnect: ($, { isOpen }) => $.evolve({ isConnectOpen: isOpen }),
	},
	head: ({ props, queries }) => {
		const service = AsyncResult.isSuccess(queries.project)
			? queries.project.value.services.find(({ id }) => id === props.serviceId)
			: undefined;
		return [
			Head.title(service === undefined ? "Folium" : `${service.name} | Folium`),
			HtmlHead.meta({ name: "robots", content: "noindex" }),
		];
	},
	view: (h, { section, opened, isConnectOpen }) =>
		AsyncResult.builder(h.queries.project)
			.onErrorTag("NotFound", () => NotFoundPage(h, { key: "missing" }))
			.onErrorTag("Unauthorized", () =>
				SignIn(h, { key: "sign-in", props: { callbackUrl: "/app" } }),
			)
			.onSuccess((project) => {
				const service = project.services.find(
					({ id }) => id === h.props.serviceId,
				);
				const engine = service === undefined ? null : getEngine(service);
				if (service === undefined || engine === null) {
					return NotFoundPage(h, { key: "missing" });
				}
				const serviceId = service.id;
				const { session } = h.queries;
				const organization = AsyncResult.isSuccess(session)
					? session.value.organizations.find(
							({ id }) => id === project.organizationId,
						)
					: undefined;
				const tables = AsyncResult.isSuccess(h.queries.tables)
					? h.queries.tables.value
					: [];
				const projectUrl = AppRoute.Project.href({
					params: { id: project.id },
				});

				return h.main.children(
					h.div
						.class("workspace database-page")
						.attr("data-stage", "open")
						.children(
							WorkspaceBar(h, {
								organization: organization ?? null,
								isLinked: true,
								title: [
									h.a
										.class("organization")
										.attr("href", projectUrl)
										.children(h.span(project.name)),
									Icon(h, { icon: Database }),
									h.h1(service.name),
								],
								actions: [
									Popover(h, {
										key: "connect",
										props: { open: isConnectOpen, align: "end", sideOffset: 8 },
										onEmit: {
											RequestedOpen: () =>
												DatabasePageMessage.ChangedConnect({ isOpen: true }),
											RequestedClose: () =>
												DatabasePageMessage.ChangedConnect({ isOpen: false }),
											Settled: () => undefined,
										},
										view: (popover) =>
											h.div.class("contents").children(
												popover
													.trigger({
														element: h.button.class(
															buttonVariants({
																variant: "outline",
																size: "sm",
															}),
														),
													})
													.children("Connect"),
												popover
													.portal(h.div)
													?.children(
														popover
															.positioner(h.div)
															.children(
																popover
																	.popup(h.div.class("connect-popup"))
																	.attr("aria-label", "Connect")
																	.children(Connect(h, { service })),
															),
													),
											),
									}),
									ButtonLink(h, {
										href: projectUrl,
										variant: "ghost",
										size: "icon",
									})
										.attr("aria-label", "Back to project")
										.children(Icon(h, { icon: ArrowLeft })),
								],
							}),
							engine === "postgres" &&
								h.div
									.class("database-nav")
									.attrs({ role: "navigation", "aria-label": "Database" })
									.children(
										Section.literals.map((name) =>
											h.button
												.key(name)
												.attrs({
													type: "button",
													"aria-current": name === section ? "page" : undefined,
												})
												.on(
													"click",
													DatabasePageMessage.ClickedSection({ section: name }),
												)
												.children(
													Icon(h, { icon: sections[name].icon }),
													sections[name].label,
												),
										),
										h.h2("Tables"),
										tables.map(({ name, reference }) =>
											h.button
												.key(reference)
												.attr("type", "button")
												.on(
													"click",
													DatabasePageMessage.ClickedTable({ reference }),
												)
												.children(Icon(h, { icon: Table2 }), h.span(name)),
										),
									),
							h.div.class("database-section").children(
								h.div
									.class("database-query")
									.attr("hidden", section === "query" ? undefined : "")
									.children(
										QueryConsole(h, {
											key: "console",
											props: { serviceId, engine, opened },
										}),
									),
								section === "users" &&
									DatabaseUsers(h, { key: "users", props: { serviceId } }),
								section === "extensions" &&
									Extensions(h, { key: "extensions", props: { serviceId } }),
							),
						),
				);
			})
			.orElse(() =>
				h.main.children(
					h.div
						.class("workspace")
						.attrs({ "data-stage": "open", "aria-busy": "true" }),
				),
			),
});

export const DatabasePage = DatabasePageNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(WatchSession.layer, WatchProject.layer, ListTables.layer),
	),
);
