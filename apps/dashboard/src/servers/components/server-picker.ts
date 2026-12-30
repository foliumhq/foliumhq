import type { Server } from "@foliumhq/api/server";
import { CloudProvider } from "@foliumhq/api/server";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, ChevronRight, Copy } from "lucide";
import { CopyText } from "#components/copy-text";
import { OpenUrl } from "#components/open-url";
import { CreateInstallCommand } from "../commands/create-install-command";
import { CreateServer } from "../commands/create-server";
import { ListServerOffers } from "../queries/list-server-offers";

export const providerNames: Record<Server["provider"], string> = {
	vultr: "Vultr",
	digitalocean: "DigitalOcean",
	aws: "AWS",
	own: "Your machine",
};

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const ServerPickerMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	ClickedOffer: { provider: CloudProvider },
	SucceededCreateServer: { authorizeUrl: Schema.NullOr(Schema.String) },
	SucceededCreateInstallCommand: { command: Schema.String },
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
	FailedRequest: { reason: Schema.String },
});

const createInstallCommand = (organizationId: string) =>
	CreateInstallCommand.make({ organizationId }).pipe(
		Command.match({
			onSuccess: ({ command }) =>
				ServerPickerMessage.SucceededCreateInstallCommand({ command }),
			onFailure: () =>
				ServerPickerMessage.FailedRequest({ reason: "Couldn’t reach Folium" }),
		}),
	);

const ServerPickerNoDeps = Html.component({
	name: "ServerPicker",
	props: Schema.Struct({ organizationId: Schema.String }),
	model: Schema.Struct({
		command: Schema.NullOr(Schema.String),
		isCopied: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: ServerPickerMessage,
	queries: {
		offers: { query: ListServerOffers, args: () => ({}) },
	},
}).make({
	init: ($) =>
		$.set({ command: null, isCopied: false, error: null }).run(
			createInstallCommand($.props.organizationId),
		),
	update: {
		ClickedRetry: ($) =>
			$.evolve({ error: null }).run(
				createInstallCommand($.props.organizationId),
			),
		ClickedOffer: ($, { provider }) =>
			$.evolve({ error: null }).run(
				CreateServer.make({
					organizationId: $.props.organizationId,
					provider,
				}).pipe(
					Command.match({
						onSuccess: ({ authorizeUrl }) =>
							ServerPickerMessage.SucceededCreateServer({ authorizeUrl }),
						onFailure: (error) =>
							ServerPickerMessage.FailedRequest({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			),
		SucceededCreateServer: ($, { authorizeUrl }) =>
			authorizeUrl === null
				? $.model
				: $.run(
						OpenUrl.make({ url: authorizeUrl, target: "_blank" }).pipe(
							Command.asNoop,
						),
					),
		SucceededCreateInstallCommand: ($, { command }) => $.evolve({ command }),
		ClickedCopy: ($) =>
			$.model.command === null
				? $.model
				: $.run(
						CopyText.make({ text: $.model.command }).pipe(
							Command.map((isCopied) =>
								ServerPickerMessage.CompletedCopy({ isCopied }),
							),
						),
					),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { command, isCopied, error }) => {
		const offers = AsyncResult.isSuccess(h.queries.offers)
			? h.queries.offers.value
			: [];
		const isCreating = h.isRunning(CreateServer);

		return h.div.class("server-picker").children(
			h.h3("Run this on any Linux machine"),
			h.div.class("dialog-command").children(
				h.code(command),
				command === null && error !== null
					? Button(h, {
							variant: "ghost",
							size: "sm",
							onPress: ServerPickerMessage.ClickedRetry(),
						}).children("Try again")
					: Button(h, {
							variant: "ghost",
							size: "icon",
							disabled: command === null,
							onPress: ServerPickerMessage.ClickedCopy(),
						})
							.attr("aria-label", isCopied ? "Copied" : "Copy the command")
							.children(Icon(h, { icon: isCopied ? Check : Copy })),
			),
			offers.length > 0 && h.h3.key("create").children("Or create one"),
			h.div
				.class("dialog-list")
				.attr("aria-busy", `${isCreating}`)
				.children(
					offers.map(({ provider, specs, location, pricePerMonth }) =>
						h.button
							.key(provider)
							.class("dialog-row")
							.attr("type", "button")
							.disabled(isCreating)
							.on("click", ServerPickerMessage.ClickedOffer({ provider }))
							.children(
								providerNames[provider],
								h.small(`${specs} · ${location}`),
								h.span
									.class("row-end")
									.children(
										`$${pricePerMonth}/mo`,
										Icon(h, { icon: ChevronRight }),
									),
							),
					),
				),
			error !== null &&
				h.p.class("form-error").attr("role", "alert").children(error),
		);
	},
});

export const ServerPicker = ServerPickerNoDeps.pipe(
	Component.provide([
		ListServerOffers.layer,
		CreateServer.layer,
		CreateInstallCommand.layer,
	]),
);
