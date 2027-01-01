import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, Copy, Terminal } from "lucide";
import { CopyText } from "#components/copy-text";
import { getSetupPrompt } from "../../get-setup-prompt";

const CliRowMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
});

export const CliRow = Html.component({
	name: "CliRow",
	props: Schema.Struct({
		projectId: Schema.String,
	}),
	model: Schema.Struct({ isCopied: Schema.Boolean }),
	message: CliRowMessage,
}).make({
	init: () => ({ isCopied: false }),
	update: {
		ClickedCopy: ($) =>
			$.run(
				CopyText.make({ text: getSetupPrompt($.props.projectId) }).pipe(
					Command.map((isCopied) => CliRowMessage.CompletedCopy({ isCopied })),
				),
			),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
	},
	view: (h, { isCopied }) =>
		h.div.class("palette-rows").children(
			h.button
				.class("palette-row")
				.attr("type", "button")
				.on("click", CliRowMessage.ClickedCopy())
				.children(
					Icon(h, { icon: Terminal }),
					"Deploy with the CLI",
					h.small(isCopied ? "Copied" : "Copy for your agent"),
					Icon(h, { icon: isCopied ? Check : Copy }),
				),
		),
});
