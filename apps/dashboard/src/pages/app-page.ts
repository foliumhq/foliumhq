import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { ReadLastOrganization } from "#organizations/commands/last-organization";
import { AppRoute } from "#routes";
import { WatchSession } from "#session/queries/watch-session";

const Navigation = Router.navigable(AppRoute);

const AppPageMessage = UiSchema.TaggedEnum({
	ChangedSession: {},
	CompletedReadLastOrganization: { lastId: Schema.NullOr(Schema.String) },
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
			return AsyncResult.isSuccess(session)
				? $.run(
						ReadLastOrganization.make({}).pipe(
							Command.map((lastId) =>
								AppPageMessage.CompletedReadLastOrganization({ lastId }),
							),
						),
					)
				: $.model;
		},
		CompletedReadLastOrganization: ($, { lastId }) => {
			const { session } = $.queries;
			if (!AsyncResult.isSuccess(session)) return $.model;
			const { openProjectId, organizations } = session.value;
			const last =
				organizations.length > 1
					? organizations.find(({ id }) => id === lastId)
					: undefined;
			if (last === undefined && openProjectId !== null) {
				return $.run(
					Navigation.Project.replace({ params: { id: openProjectId } }).pipe(
						Command.asNoop,
					),
				);
			}
			const organization = last ?? organizations[0];
			return organization === undefined
				? $.model
				: $.run(
						Navigation.Organization.replace({
							params: { id: organization.id },
						}).pipe(Command.asNoop),
					);
		},
	},
	head: () => [HtmlHead.meta({ name: "robots", content: "noindex" })],
	view: (h) => h.main.attr("aria-busy", "true"),
});

export const AppPage = AppPageNoDeps.pipe(
	Component.provide(WatchSession.layer),
);
