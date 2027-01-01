import { Deployment, LogLine } from "@foliumhq/api/deployment";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, Copy } from "lucide";
import { CopyText } from "#components/copy-text";
import { quoteArgument } from "#components/quote-argument";
import { getFixPrompt } from "../get-fix-prompt";

const DeploymentFailureMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
});

export const DeploymentFailure = Html.component({
	name: "DeploymentFailure",
	props: Schema.Struct({
		projectId: Schema.String,
		service: Schema.Struct({ id: Schema.String, name: Schema.String }),
		deployment: Deployment,
		lines: Schema.Array(LogLine),
		isLatest: Schema.Boolean,
		projectHandle: Schema.String,
	}),
	model: Schema.Struct({ isCopied: Schema.Boolean }),
	message: DeploymentFailureMessage,
}).make({
	init: () => ({ isCopied: false }),
	update: {
		ClickedCopy: ($) =>
			$.run(
				CopyText.make({ text: getFixPrompt($.props) }).pipe(
					Command.map((isCopied) =>
						DeploymentFailureMessage.CompletedCopy({ isCopied }),
					),
				),
			),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
	},
	view: (h, { isCopied }) => {
		const { service, deployment, isLatest, projectHandle } = h.props;
		const logsCommand = `folium logs ${quoteArgument(service.name)} -p ${projectHandle}`;
		return h.div.class("deployment-failure").children(
			h.p
				.attr("role", "alert")
				.children(
					StatusDot(h, { status: "failed" }),
					h.span(deployment.error ?? "Failed"),
				),
			isLatest && h.code.attr("title", logsCommand).children(logsCommand),
			Button(h, {
				size: "sm",
				onPress: DeploymentFailureMessage.ClickedCopy(),
			}).children(
				Icon(h, { icon: isCopied ? Check : Copy }),
				isCopied ? "Copied" : "Copy for your agent to fix",
			),
		);
	},
});
