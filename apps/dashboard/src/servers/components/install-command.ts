import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, Copy } from "lucide";
import { CopyText } from "#components/copy-text";
import { CreateInstallCommand } from "../commands/create-install-command";

const InstallCommandMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	SucceededCreate: { command: Schema.String },
	FailedCreate: {},
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
});

const InstallCommandProps = Schema.Struct({
	organizationId: Schema.String,
	refusedId: Schema.optionalKey(Schema.String),
});

const create = (props: typeof InstallCommandProps.Type) =>
	CreateInstallCommand.make(props).pipe(
		Command.match({
			onSuccess: ({ command }) =>
				InstallCommandMessage.SucceededCreate({ command }),
			onFailure: () => InstallCommandMessage.FailedCreate(),
		}),
	);

const InstallCommandNoDeps = Html.component({
	name: "InstallCommand",
	props: InstallCommandProps,
	model: Schema.Struct({
		command: Schema.NullOr(Schema.String),
		isCopied: Schema.Boolean,
		hasFailed: Schema.Boolean,
	}),
	message: InstallCommandMessage,
}).make({
	init: ($) =>
		$.set({ command: null, isCopied: false, hasFailed: false }).run(
			create($.props),
		),
	update: {
		ClickedRetry: ($) => $.evolve({ hasFailed: false }).run(create($.props)),
		SucceededCreate: ($, { command }) => $.evolve({ command }),
		FailedCreate: ($) => $.evolve({ hasFailed: true }),
		ClickedCopy: ($) =>
			$.model.command === null
				? $.model
				: $.run(
						CopyText.make({ text: $.model.command }).pipe(
							Command.map((isCopied) =>
								InstallCommandMessage.CompletedCopy({ isCopied }),
							),
						),
					),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
	},
	view: (h, { command, isCopied, hasFailed }) =>
		h.div.children(
			h.div.class("dialog-command").children(
				h.code(command),
				hasFailed
					? Button(h, {
							variant: "ghost",
							size: "sm",
							onPress: InstallCommandMessage.ClickedRetry(),
						}).children("Try again")
					: Button(h, {
							variant: "ghost",
							size: "icon",
							disabled: command === null,
							onPress: InstallCommandMessage.ClickedCopy(),
						})
							.attr("aria-label", isCopied ? "Copied" : "Copy the command")
							.children(Icon(h, { icon: isCopied ? Check : Copy })),
			),
			hasFailed &&
				h.p
					.class("form-error")
					.attr("role", "alert")
					.children("Couldn’t reach Folium"),
		),
});

export const InstallCommand = InstallCommandNoDeps.pipe(
	Component.provide([CreateInstallCommand.layer]),
);
