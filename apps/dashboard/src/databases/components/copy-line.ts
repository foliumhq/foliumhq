import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, Copy } from "lucide";
import { CopyText } from "#components/copy-text";

const CopyLineMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
});

export const CopyLine = Html.component({
	name: "CopyLine",
	props: Schema.Struct({ text: Schema.String }),
	model: Schema.Struct({ isCopied: Schema.Boolean }),
	message: CopyLineMessage,
}).make({
	init: () => ({ isCopied: false }),
	update: {
		ClickedCopy: ($) =>
			$.run(
				CopyText.make($.props).pipe(
					Command.map((isCopied) =>
						CopyLineMessage.CompletedCopy({ isCopied }),
					),
				),
			),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
	},
	view: (h, { isCopied }) =>
		h.button
			.class("copy-line")
			.attrs({ type: "button", "aria-label": `Copy ${h.props.text}` })
			.on("click", CopyLineMessage.ClickedCopy())
			.children(
				h.code(h.props.text),
				Icon(h, { icon: isCopied ? Check : Copy }),
			),
});
