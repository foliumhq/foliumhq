import { DatabaseHost, databaseHostNames } from "@foliumhq/api/hosting";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ConfirmDialog } from "#components/confirm-dialog";
import { OpenUrl } from "#components/open-url";
import { MoveDatabase } from "../commands/move-database";

export const DatabaseMove = Schema.Struct({
	serviceId: Schema.String,
	name: Schema.String,
	server: Schema.String,
	host: DatabaseHost,
	pricePerMonth: Schema.Finite,
	apps: Schema.Array(Schema.String),
	restarts: Schema.Boolean,
});

const appNames = new Intl.ListFormat("en", { type: "conjunction" });

const MoveDatabaseDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedMove: {},
	SucceededMove: { authorizeUrl: Schema.NullOr(Schema.String) },
	FailedMove: { reason: Schema.String },
});

const MoveDatabaseDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} });

const MoveDatabaseDialogNoDeps = Html.component({
	name: "MoveDatabaseDialog",
	props: DatabaseMove,
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: MoveDatabaseDialogMessage,
	events: MoveDatabaseDialogEvents,
}).make({
	init: () => ({ error: null }),
	update: {
		RequestedCloseDialog: ($) =>
			$.emit(MoveDatabaseDialogEvents.RequestedClose()),
		ClickedMove: ($) => {
			const { serviceId, host } = $.props;
			return $.evolve({ error: null }).run(
				MoveDatabase.make({ serviceId, host }).pipe(
					Command.match({
						onSuccess: ({ authorizeUrl }) =>
							MoveDatabaseDialogMessage.SucceededMove({ authorizeUrl }),
						onFailure: (error) =>
							MoveDatabaseDialogMessage.FailedMove({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			);
		},
		SucceededMove: ($, { authorizeUrl }) =>
			authorizeUrl === null
				? $.emit(MoveDatabaseDialogEvents.RequestedClose())
				: $.run(
						OpenUrl.make({ url: authorizeUrl, target: "_self" }).pipe(
							Command.asNoop,
						),
					),
		FailedMove: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { error }) => {
		const { name, server, host, pricePerMonth, apps, restarts } = h.props;
		const hostName = databaseHostNames[host];
		const redeploy =
			apps.length === 0
				? "The apps that use it redeploy once"
				: `${appNames.format(apps)} ${apps.length === 1 ? "redeploys" : "redeploy"} once`;

		return ConfirmDialog(h, {
			key: "move-database",
			title: `Move ${name} to ${hostName}?`,
			action: "Move",
			variant: "default",
			error,
			isRunning: h.isRunning(MoveDatabase),
			onConfirm: MoveDatabaseDialogMessage.ClickedMove(),
			onRequestClose: MoveDatabaseDialogMessage.RequestedCloseDialog(),
			children: [
				h.p
					.class("move-online")
					.children(
						StatusDot(h, { status: "online" }),
						"Apps keep reading and saving while the data copies",
					),
				h.dl
					.class("move-effects")
					.children(
						restarts && h.dt.key("start").children("When it starts"),
						restarts &&
							h.dd
								.key("start-effects")
								.children(
									h.span(`${name} restarts`),
									h.span("Queries fail for a few seconds"),
								),
						h.dt("At the switch"),
						h.dd(
							h.span("Queries wait a few seconds"),
							h.span("Open connections close, so a few queries can fail"),
						),
						h.dt("At the end"),
						h.dd(
							h.span(redeploy),
							h.span("Apps with a pasted address need the new one"),
						),
						h.dt("Until it’s done"),
						h.dd(
							h.span("Changing tables fails"),
							h.span("Don’t deploy a database migration"),
							h.span("Timeouts set in a database address don’t apply"),
							h.span(
								"Apps that set a role or isolation level there can’t connect",
							),
						),
						h.dt("After"),
						h.dd(
							h.span(`${hostName} bills you, from $${pricePerMonth} a month`),
							h.span(`Queries take longer, since they leave ${server}`),
							h.span("Folium can’t move it back yet"),
							h.span(`The old copy stays on ${server} for 7 days`),
						),
					),
				h.p
					.class("dialog-text")
					.children(
						"If anything fails before the switch, the apps stay on the old database and nothing is lost.",
					),
			],
		});
	},
});

export const MoveDatabaseDialog = MoveDatabaseDialogNoDeps.pipe(
	Component.provide(MoveDatabase.layer),
);
