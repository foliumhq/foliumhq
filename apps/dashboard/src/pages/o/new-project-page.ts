import { ProjectStart } from "@foliumhq/api/project";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { CreateProject } from "#projects/commands/create-project";
import { RepoPalette } from "#projects/components/canvas/repo-palette";
import { WorkspaceBar } from "#projects/components/workspace-bar";
import { WorkspaceNotice } from "#projects/components/workspace-notice";
import { getReposError } from "#repos/queries/get-repos-error";
import { SearchRepos } from "#repos/queries/search-repos";
import { AppRoute } from "#routes";
import { SignIn } from "#session/components/sign-in";
import { WatchSession } from "#session/queries/watch-session";
import { NotFoundPage } from "../not-found-page";

const Navigation = Router.navigable(AppRoute);

const NewProjectPageMessage = UiSchema.TaggedEnum({
	UpdatedSearch: { search: Schema.String },
	SubmittedSearch: {},
	PickedStart: { start: ProjectStart },
	SucceededCreateProject: { projectId: Schema.String },
	FailedCreateProject: { reason: Schema.String },
	ClickedDismissNotice: {},
});

const NewProjectPageNoDeps = Html.component({
	name: "NewProjectPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		search: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: NewProjectPageMessage,
	queries: {
		session: { query: WatchSession, args: () => ({}) },
		repos: {
			query: SearchRepos,
			debounce: "200 millis",
			args: ({ model }) => ({ search: model.search }),
		},
	},
}).make({
	init: () => ({ search: "", error: null }),
	update: ($, message) => {
		const { model, props } = $;
		const create = (start: ProjectStart) =>
			$.evolve({ error: null }).run(
				CreateProject.make({ organizationId: props.id, start }).pipe(
					Command.match({
						onSuccess: ({ projectId }) =>
							NewProjectPageMessage.SucceededCreateProject({ projectId }),
						onFailure: (error) =>
							NewProjectPageMessage.FailedCreateProject({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			);

		return NewProjectPageMessage.match(message, {
			UpdatedSearch: ({ search }) => $.evolve({ search }),
			SubmittedSearch: () => {
				const repo = model.search.trim();
				return repo === "" ? model : create({ _tag: "Repo", repo });
			},
			PickedStart: ({ start }) => create(start),
			SucceededCreateProject: ({ projectId }) =>
				$.run(
					Navigation.Project.replace({ params: { id: projectId } }).pipe(
						Command.asNoop,
					),
				),
			FailedCreateProject: ({ reason }) => $.evolve({ error: reason }),
			ClickedDismissNotice: () => $.evolve({ error: null }),
		});
	},
	head: () => [
		Head.title("New project | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h, { search, error }) => {
		const organizationId = h.props.id;

		return AsyncResult.builder(h.queries.session)
			.onErrorTag("Unauthorized", () =>
				SignIn(h, {
					key: "sign-in",
					props: {
						callbackUrl: AppRoute.NewProject.href({
							params: { id: organizationId },
						}),
					},
				}),
			)
			.orElse(() => {
				const { session } = h.queries;
				const organization = AsyncResult.isSuccess(session)
					? session.value.organizations.find(({ id }) => id === organizationId)
					: null;
				if (organization === undefined) {
					return NotFoundPage(h, { key: "missing" });
				}

				return h.main
					.class("workspace")
					.attr("data-stage", "open")
					.children(
						WorkspaceBar(h, {
							organization,
							isLinked: true,
							title: [h.span("New project")],
							actions: [],
						}),
						h.div
							.class("workspace-body")
							.attr("aria-busy", `${h.isRunning(CreateProject)}`)
							.children(
								error !== null &&
									WorkspaceNotice(h, {
										notice: error,
										onDismiss: NewProjectPageMessage.ClickedDismissNotice(),
									}),
								RepoPalette(h, {
									search,
									repos: AsyncResult.isSuccess(h.queries.repos)
										? h.queries.repos.value
										: null,
									reposError: getReposError(h.queries.repos),
									reading: null,
									onUpdateSearch: (search) =>
										NewProjectPageMessage.UpdatedSearch({ search }),
									onSubmitSearch: NewProjectPageMessage.SubmittedSearch(),
									onPressRepo: (repo) =>
										NewProjectPageMessage.PickedStart({
											start: { _tag: "Repo", repo },
										}),
									onPressDatabase: (engine) =>
										NewProjectPageMessage.PickedStart({
											start: { _tag: "Database", engine },
										}),
								}),
							),
					);
			});
	},
});

export const NewProjectPage = NewProjectPageNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(WatchSession.layer, SearchRepos.layer, CreateProject.layer),
	),
);
