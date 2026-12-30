import { formatServers, Plan, PlanId, plans } from "@foliumhq/api/plan";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, ChevronRight } from "lucide";
import { formatDay } from "#components/format-day";
import { OpenUrl } from "#components/open-url";
import { ChangePlan } from "../commands/change-plan";

const PlanPickerMessage = UiSchema.TaggedEnum({
	ClickedPlan: { id: PlanId },
	SucceededChangePlan: { url: Schema.NullOr(Schema.String) },
	FailedChangePlan: { reason: Schema.String },
});

const PlanPickerNoDeps = Html.component({
	name: "PlanPicker",
	props: Schema.Struct({
		organizationId: Schema.String,
		plan: Plan,
		isUpgrade: Schema.Boolean,
	}),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: PlanPickerMessage,
}).make({
	init: () => ({ error: null }),
	update: {
		ClickedPlan: ($, { id }) =>
			$.evolve({ error: null }).run(
				ChangePlan.make({
					organizationId: $.props.organizationId,
					plan: id,
				}).pipe(
					Command.match({
						onSuccess: ({ url }) =>
							PlanPickerMessage.SucceededChangePlan({ url }),
						onFailure: (error) =>
							PlanPickerMessage.FailedChangePlan({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			),
		SucceededChangePlan: ($, { url }) =>
			url === null
				? $.model
				: $.run(OpenUrl.make({ url, target: "_self" }).pipe(Command.asNoop)),
		FailedChangePlan: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { error }) => {
		const { plan, isUpgrade } = h.props;
		const { next } = plan;
		const isChanging = h.isRunning(ChangePlan);
		const shown = PlanId.literals.filter(
			(id) => !isUpgrade || plans[id].serverLimit > plan.serverLimit,
		);

		return h.div.class("contents").children(
			h.div
				.class("dialog-list")
				.attr("aria-busy", `${isChanging}`)
				.children(
					shown.map((id) => {
						const { name, dollarsPerMonth, serverLimit } = plans[id];
						const isCurrent = id === plan.id;
						const servers = formatServers(
							isCurrent ? plan.serverLimit : serverLimit,
						);
						const price = `$${dollarsPerMonth}/mo`;

						if (isCurrent && next === null) {
							return h.div
								.key(id)
								.class("dialog-row")
								.attr("aria-current", "true")
								.children(
									name,
									h.small(servers),
									h.span
										.class("row-end")
										.children(price, Icon(h, { icon: Check })),
								);
						}
						if (id === next?.id) {
							return h.div
								.key(id)
								.class("dialog-row")
								.children(
									name,
									h.small(`${servers} · from ${formatDay(next.startsAt)}`),
									h.span.class("row-end").children(price),
								);
						}
						return h.button
							.key(id)
							.class("dialog-row")
							.attr("type", "button")
							.disabled(isChanging)
							.on("click", PlanPickerMessage.ClickedPlan({ id }))
							.children(
								name,
								h.small(
									isCurrent && next !== null
										? `${servers} · until ${formatDay(next.startsAt)}`
										: servers,
								),
								h.span
									.class("row-end")
									.children(
										isCurrent ? `Keep for ${price}` : price,
										Icon(h, { icon: ChevronRight }),
									),
							);
					}),
				),
			error !== null &&
				h.p.class("form-error").attr("role", "alert").children(error),
		);
	},
});

export const PlanPicker = PlanPickerNoDeps.pipe(
	Component.provide(ChangePlan.layer),
);
