import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { isLive } from "#api/services/folium";
import { OpenUrl } from "#components/open-url";
import { SaveLastOrganization } from "#organizations/commands/last-organization";
import { ProjectCanvas } from "#projects/components/canvas/project-canvas";
import { WatchProject } from "#projects/queries/watch-project";
import { AppRoute } from "#routes";
import { SignIn } from "#session/components/sign-in";
import { NotFoundPage } from "../not-found-page";

const Navigation = Router.navigable(AppRoute);

const ProjectPageMessage = UiSchema.TaggedEnum({
	RequestedSite: {},
	ChangedProject: {},
});

const ProjectPageNoDeps = Html.component({
	name: "ProjectPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ organizationId: Schema.NullOr(Schema.String) }),
	message: ProjectPageMessage,
	queries: {
		project: {
			query: WatchProject,
			args: ({ props }) => ({ projectId: props.id }),
			onChange: () => ProjectPageMessage.ChangedProject(),
		},
	},
}).make({
	init: () => ({ organizationId: null }),
	update: {
		RequestedSite: ($) =>
			$.run(
				OpenUrl.make({ url: AppRoute.Index.href(), target: "_self" }).pipe(
					Command.asNoop,
				),
			),
		ChangedProject: ($) => {
			const { project } = $.queries;
			if (AsyncResult.isSuccess(project)) {
				const { organizationId } = project.value;
				return $.evolve({ organizationId }).run(
					SaveLastOrganization.make({ organizationId }).pipe(Command.asNoop),
				);
			}
			const isGone = AsyncResult.builder(project)
				.onErrorTag("NotFound", () => true)
				.orElse(() => false);
			const { organizationId } = $.model;
			return organizationId === null || !isGone
				? $.model
				: $.run(
						Navigation.Organization.replace({
							params: { id: organizationId },
						}).pipe(Command.asNoop),
					);
		},
	},
	head: ({ queries }) => [
		Head.title(
			AsyncResult.isSuccess(queries.project)
				? `${queries.project.value.name} | Folium`
				: "Folium",
		),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h) =>
		AsyncResult.builder(h.queries.project)
			.onErrorTag("NotFound", () => NotFoundPage(h, { key: "missing" }))
			.onErrorTag("Unauthorized", () =>
				SignIn(h, { key: "sign-in", props: { callbackUrl: "/app" } }),
			)
			.orElse(() =>
				h.main.children(
					ProjectCanvas(h, {
						key: "canvas",
						props: {
							projectId: h.props.id,
							stage: "open",
							deployRequests: 0,
							canCollapse: !isLive,
						},
						onEmit: {
							RequestedExpand: () => undefined,
							RequestedCollapse: () => ProjectPageMessage.RequestedSite(),
						},
					}),
				),
			),
});

export const ProjectPage = ProjectPageNoDeps.pipe(
	Component.provide(WatchProject.layer),
);
