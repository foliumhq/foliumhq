import { formatServers, type Plan, plans } from "@foliumhq/api/plan";
import type { Server } from "@foliumhq/api/server";
import { CloudProvider } from "@foliumhq/api/server";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronRight } from "lucide";
import { OpenUrl } from "#components/open-url";
import { PlanPicker } from "#plans/components/plan-picker";
import { getRoomierPlans } from "#plans/get-roomier-plans";
import { WatchPlan } from "#plans/queries/watch-plan";
import { CreateServer } from "../commands/create-server";
import { ListServerOffers } from "../queries/list-server-offers";
import { InstallCommand } from "./install-command";

export const providerNames: Record<Server["provider"], string> = {
	vultr: "Vultr",
	digitalocean: "DigitalOcean",
	aws: "AWS",
	own: "Your machine",
};

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const getNextStep = (plan: Plan) => {
	if (getRoomierPlans(plan).length === 0) {
		return "Write to hello@foliumhq.com to add more";
	}
	return plan.canChange ? "Upgrade to add more" : "Ask an owner to upgrade";
};

const ServerPickerMessage = UiSchema.TaggedEnum({
	ClickedOffer: { provider: CloudProvider },
	SucceededCreateServer: { authorizeUrl: Schema.NullOr(Schema.String) },
	FailedRequest: { reason: Schema.String },
});

const ServerPickerNoDeps = Html.component({
	name: "ServerPicker",
	props: Schema.Struct({ organizationId: Schema.String }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: ServerPickerMessage,
	queries: {
		offers: { query: ListServerOffers, args: () => ({}) },
		plan: {
			query: WatchPlan,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
	},
}).make({
	init: () => ({ error: null }),
	update: {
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
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { error }) => {
		const { organizationId } = h.props;
		const plan = AsyncResult.isSuccess(h.queries.plan)
			? h.queries.plan.value
			: null;
		const isFull = plan !== null && plan.serverCount >= plan.serverLimit;
		const offers =
			!isFull && AsyncResult.isSuccess(h.queries.offers)
				? h.queries.offers.value
				: [];
		const isCreating = h.isRunning(CreateServer);

		return h.div.class("server-picker").children(
			plan !== null &&
				isFull &&
				h.h3
					.key("full")
					.children(
						`${plans[plan.id].name} includes ${formatServers(plan.serverLimit)}. ${getNextStep(plan)}`,
					),
			plan !== null &&
				isFull &&
				plan.canChange &&
				PlanPicker(h, {
					key: "plans",
					props: { organizationId, plan, offered: getRoomierPlans(plan) },
				}),
			h.h3(
				isFull
					? "Run this to update a server you already added"
					: "Run this on any Linux machine",
			),
			InstallCommand(h, { key: "command", props: { organizationId } }),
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
		WatchPlan.layer,
		CreateServer.layer,
	]),
);
