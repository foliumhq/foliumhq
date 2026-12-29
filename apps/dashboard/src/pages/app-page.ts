import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { AppRoute } from "#routes";
import { WatchSession } from "#session/queries/watch-session";

const Navigation = Router.navigable(AppRoute);

const AppPageMessage = UiSchema.TaggedEnum({
	ChangedSession: {},
});

const AppPageNoDeps = Html.component({
	name: "AppPage",
	model: Schema.Null,
	message: AppPageMessage,
	queries: {
		session: {
			query: WatchSession,
			args: () => ({}),
			onChange: () => AppPageMessage.ChangedSession(),
		},
	},
}).make({
	init: () => null,
	update: {
		ChangedSession: ($) => {
			const session = $.queries.session;
			if (AsyncResult.isFailure(session)) {
				return $.run(Navigation.SignIn.replace().pipe(Command.asNoop));
			}
			if (!AsyncResult.isSuccess(session)) return $.model;
			const { openProjectId } = session.value;
			return openProjectId === null
				? $.model
				: $.run(
						Navigation.Project.replace({ params: { id: openProjectId } }).pipe(
							Command.asNoop,
						),
					);
		},
	},
	head: () => [HtmlHead.meta({ name: "robots", content: "noindex" })],
	view: (h) => h.main.attr("aria-busy", "true"),
});

export const AppPage = AppPageNoDeps.pipe(
	Component.provide(WatchSession.layer),
);
