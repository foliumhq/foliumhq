import { Plan, PlanId } from "@foliumhq/api/plan";
import { Button } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { OpenUrl } from "#components/open-url";
import { OpenBilling } from "../commands/open-billing";
import { PlanPicker } from "./plan-picker";

const PlanDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedBilling: {},
	SucceededOpenBilling: { url: Schema.String },
	FailedOpenBilling: { reason: Schema.String },
});

const PlanDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} });

const PlanDialogNoDeps = Html.component({
	name: "PlanDialog",
	props: Schema.Struct({ organizationId: Schema.String, plan: Plan }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: PlanDialogMessage,
	events: PlanDialogEvents,
}).make({
	init: () => ({ error: null }),
	update: {
		RequestedCloseDialog: ($) => $.emit(PlanDialogEvents.RequestedClose()),
		ClickedBilling: ($) =>
			$.evolve({ error: null }).run(
				OpenBilling.make({ organizationId: $.props.organizationId }).pipe(
					Command.match({
						onSuccess: ({ url }) =>
							PlanDialogMessage.SucceededOpenBilling({ url }),
						onFailure: (error) =>
							PlanDialogMessage.FailedOpenBilling({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			),
		SucceededOpenBilling: ($, { url }) =>
			$.run(OpenUrl.make({ url, target: "_self" }).pipe(Command.asNoop)),
		FailedOpenBilling: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { error }) => {
		const { organizationId, plan } = h.props;

		return Dialog(h, {
			key: "plan",
			title: "Plan",
			isOpen: true,
			onRequestClose: PlanDialogMessage.RequestedCloseDialog(),
			children: [
				PlanPicker(h, {
					key: "picker",
					props: { organizationId, plan, offered: PlanId.literals },
				}),
				error !== null &&
					h.p
						.key("error")
						.class("form-error")
						.attr("role", "alert")
						.children(error),
				plan.id !== "free" &&
					h.div
						.key("actions")
						.class("dialog-actions")
						.children(
							Button(h, {
								variant: "outline",
								size: "sm",
								disabled: h.isRunning(OpenBilling),
								onPress: PlanDialogMessage.ClickedBilling(),
							}).children("Card and invoices"),
						),
			],
		});
	},
});

export const PlanDialog = PlanDialogNoDeps.pipe(
	Component.provide(OpenBilling.layer),
);
