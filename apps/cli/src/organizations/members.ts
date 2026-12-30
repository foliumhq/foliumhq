import { Role } from "@foliumhq/api/organization";
import { Effect, type Option } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findOrganization, organizationFlag } from "./find-organization";

const emailArgument = Argument.String("email").pipe(
	Argument.withDescription("The member’s email"),
);

const findMember = Effect.fn("findMember")(function* (
	wanted: Option.Option<string>,
	email: string,
) {
	const folium = yield* Folium;
	const organization = yield* findOrganization(wanted);
	const members = yield* readNow(
		folium.Members({ organizationId: organization.id }),
	);
	const member = members.find((member) => member.email === email);
	if (member === undefined) {
		return yield* new CliFailure({
			code: "not_found",
			message: `${email} is not in ${organization.name}`,
			next: [`folium members list --organization ${organization.id}`],
		});
	}
	return { organization, member };
});

const list = Command.make(
	"list",
	{ organization: organizationFlag },
	Effect.fn("members.list")(function* ({ organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: organizationId } = yield* findOrganization(organization);
		const members = yield* readNow(folium.Members({ organizationId }));
		yield* output.print(
			{ members },
			formatTable(members.map(({ name, email, role }) => [name, email, role])),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List who is in an organization"),
	Command.provide(Folium.layer),
);

const invite = Command.make(
	"invite",
	{ organization: organizationFlag },
	Effect.fn("members.invite")(function* ({ organization }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id: organizationId, name } = yield* findOrganization(organization);
		const { url } = yield* folium.CreateInvite({ organizationId });
		const message = `Send this link to one person to let them into ${name}. It works once, for 7 days`;
		yield* output.print({ url, message }, `${message}:\n  ${url}`);
	}),
).pipe(
	Command.withDescription("Print a link that lets one person in"),
	Command.provide(Folium.layer),
);

const role = Command.make(
	"role",
	{
		email: emailArgument,
		role: Argument.Literals("role", Role.literals).pipe(
			Argument.withDescription("owner or member"),
		),
		organization: organizationFlag,
	},
	Effect.fn("members.role")(function* ({ email, role, organization: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { organization, member } = yield* findMember(wanted, email);
		yield* folium.SetMemberRole({
			organizationId: organization.id,
			userId: member.userId,
			role,
		});
		yield* output.print(
			{ status: "changed", email, role },
			`${member.name} is now ${role === "owner" ? "an owner" : "a member"} of ${organization.name}`,
		);
	}),
).pipe(
	Command.withDescription("Make someone an owner or a member"),
	Command.withExamples([
		{ command: "folium members role ana@example.com owner" },
	]),
	Command.provide(Folium.layer),
);

const remove = Command.make(
	"remove",
	{ email: emailArgument, organization: organizationFlag },
	Effect.fn("members.remove")(function* ({ email, organization: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { organization, member } = yield* findMember(wanted, email);
		yield* folium.RemoveMember({
			organizationId: organization.id,
			userId: member.userId,
		});
		yield* output.print(
			{ status: "removed", email },
			`Removed ${member.name} from ${organization.name}`,
		);
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription(
		"Remove someone from an organization. Use your own email to leave",
	),
	Command.provide(Folium.layer),
);

export const members = Command.make("members").pipe(
	Command.withDescription("See, invite and remove the people you work with"),
	Command.withSubcommands([list, invite, role, remove]),
);
