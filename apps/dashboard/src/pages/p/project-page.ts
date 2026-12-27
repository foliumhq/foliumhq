import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { ProjectWorkspace } from "#projects/components/workspace/project-workspace";
import { GetProject } from "#projects/queries/get-project";
import { AppRoute } from "#routes";
import { NotFoundPage } from "../not-found-page";

const Navigation = Router.navigable(AppRoute);

const ProjectPageMessage = UiSchema.TaggedEnum({
	RequestedSite: {},
});

export const ProjectPageNoDeps = Html.component({
	name: "ProjectPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Null,
	message: ProjectPageMessage,
	queries: {
		project: { query: GetProject, args: ({ props }) => ({ id: props.id }) },
	},
}).make({
	init: () => null,
	update: {
		RequestedSite: ($) => $.run(Navigation.Index.push().pipe(Command.asNoop)),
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
			.onErrorTag("ProjectNotFound", () => NotFoundPage(h, { key: "missing" }))
			.orElse(() =>
				h.main.children(
					ProjectWorkspace(h, {
						key: "workspace",
						props: {
							projectId: h.props.id,
							stage: "open",
							rolloutRequests: 0,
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
	Component.provide(GetProject.layer),
);
