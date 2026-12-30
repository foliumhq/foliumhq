import { formatServers, PlanId, plans } from "@foliumhq/api/plan";
import { DateTime, Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import {
	findOrganization,
	organizationFlag,
} from "../organizations/find-organization";
import { Output } from "../output";

const show = Command.make(
	"show",
	{ organization: organizationFlag },
	Effect.fn("plan.show")(function* ({ organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: organizationId } = yield* findOrganization(organization);
		const plan = yield* readNow(folium.Plan({ organizationId }));
		if (plan === null) {
			return yield* new CliFailure({
				code: "unavailable",
				message: "This Folium has no plans, so nothing limits your servers",
				next: [],
			});
		}
		const { id, serverLimit, next } = plan;
		const { name, dollarsPerMonth } = plans[id];
		const current = `${name}, ${formatServers(serverLimit)}, $${dollarsPerMonth}/mo`;
		yield* output.print(
			{ plan },
			next === null
				? current
				: `${current}. ${plans[next.id].name} from ${DateTime.formatIsoDateUtc(next.startsAt)}`,
		);
	}),
).pipe(
	Command.withDescription("Show an organization’s plan"),
	Command.provide(Folium.layer),
);

const change = Command.make(
	"change",
	{
		plan: Argument.Literals("plan", PlanId.literals).pipe(
			Argument.withDescription("free, hobby or pro"),
		),
		organization: organizationFlag,
	},
	Effect.fn("plan.change")(function* ({ plan, organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: organizationId, name } = yield* findOrganization(organization);
		const { url } = yield* folium.ChangePlan({ organizationId, plan });
		if (url === null) {
			const message = `${name} stays on ${plans[plan].name}`;
			return yield* output.print({ url, message }, message);
		}
		const message = `Open this to move ${name} to ${plans[plan].name}. Nothing changes until you confirm there`;
		yield* output.print({ url, message }, `${message}:\n  ${url}`);
	}),
).pipe(
	Command.withDescription("Print the page where a person confirms a new plan"),
	Command.withExamples([{ command: "folium plan change hobby" }]),
	Command.provide(Folium.layer),
);

const billing = Command.make(
	"billing",
	{ organization: organizationFlag },
	Effect.fn("plan.billing")(function* ({ organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: organizationId } = yield* findOrganization(organization);
		const { url } = yield* folium.OpenBilling({ organizationId });
		yield* output.print({ url }, url);
	}),
).pipe(
	Command.withDescription("Print the page with the card and invoices"),
	Command.provide(Folium.layer),
);

export const plan = Command.make("plan").pipe(
	Command.withDescription("See and change what you pay for"),
	Command.withSubcommands([show, change, billing]),
);
