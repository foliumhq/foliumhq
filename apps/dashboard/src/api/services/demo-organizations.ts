import { NotFound } from "@foliumhq/api/not-found";
import type { Invite, Member } from "@foliumhq/api/organization";
import { type PlanId, plans } from "@foliumhq/api/plan";
import { Unavailable } from "@foliumhq/api/unavailable";
import { DateTime, Effect, Stream, SubscriptionRef } from "effect";
import { SecureRandom } from "effect/crypto";
import type { DemoState } from "./demo-handlers";

export type DemoOrganizations = {
	organizations: ReadonlyArray<{ id: string; name: string; plan: PlanId }>;
	members: ReadonlyArray<Member & { organizationId: string }>;
	invites: ReadonlyArray<Invite & { organizationId: string }>;
};

export const demoUser = {
	id: "demo",
	name: "Demo",
	email: "demo@foliumhq.com",
	image: null,
};

const membership = (
	organizationId: string,
	role: Member["role"],
): DemoOrganizations["members"][number] => ({
	organizationId,
	userId: demoUser.id,
	name: demoUser.name,
	email: demoUser.email,
	role,
});

export const demoOrganizations: DemoOrganizations = {
	organizations: [
		{ id: "folium", name: "Folium", plan: "free" },
		{ id: "acme", name: "Acme", plan: "hobby" },
		{ id: "northwind", name: "Northwind", plan: "free" },
	],
	members: [
		membership("folium", "owner"),
		membership("acme", "owner"),
		{
			organizationId: "acme",
			userId: "ana",
			name: "Ana",
			email: "ana@example.com",
			role: "member",
		},
	],
	invites: [
		{
			id: "northwind",
			organizationId: "northwind",
			inviter: "Ana",
			expiresAt: DateTime.makeUnsafe("2027-01-06T10:00:00Z"),
		},
	],
};

export const makeDemoOrganizations = (
	state: SubscriptionRef.SubscriptionRef<DemoState>,
) => {
	const watch = <A>(select: (state: DemoState) => A) =>
		SubscriptionRef.changes(state).pipe(Stream.map(select), Stream.changes);

	const findInvite = Effect.fnUntraced(function* (token: string) {
		const { invites, organizations } = yield* SubscriptionRef.get(state);
		const invite = invites.find(({ id }) => id === token);
		const organization = organizations.find(
			({ id }) => id === invite?.organizationId,
		);
		if (invite === undefined || organization === undefined) {
			return yield* new NotFound({ entity: "invite", id: token });
		}
		return {
			organizationId: organization.id,
			organization: organization.name,
			inviter: invite.inviter,
		};
	});

	const checkOtherOwner = Effect.fnUntraced(function* (
		organizationId: string,
		userId: string,
	) {
		const { members } = yield* SubscriptionRef.get(state);
		const hasOther = members.some(
			(member) =>
				member.organizationId === organizationId &&
				member.userId !== userId &&
				member.role === "owner",
		);
		if (hasOther) return;
		return yield* new Unavailable({
			message: "An organization needs an owner. Make someone else one first",
		});
	});

	return {
		CreateOrganization: Effect.fnUntraced(function* ({
			name,
		}: {
			name: string;
		}) {
			const id = SecureRandom.uuidV4Unsafe();
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				organizations: [
					...current.organizations,
					{ id, name, plan: "free" as const },
				],
				members: [...current.members, membership(id, "owner")],
			}));
			return { organizationId: id };
		}),
		RenameOrganization: ({
			organizationId,
			name,
		}: {
			organizationId: string;
			name: string;
		}) =>
			SubscriptionRef.update(state, (current) => ({
				...current,
				organizations: current.organizations.map((organization) =>
					organization.id === organizationId
						? { ...organization, name }
						: organization,
				),
			})),
		DeleteOrganization: Effect.fnUntraced(function* ({
			organizationId,
		}: {
			organizationId: string;
		}) {
			const { projects, servers } = yield* SubscriptionRef.get(state);
			const isInside = (item: { organizationId: string }) =>
				item.organizationId === organizationId;
			if (projects.some(isInside)) {
				return yield* new Unavailable({ message: "Delete its projects first" });
			}
			if (servers.some(isInside)) {
				return yield* new Unavailable({ message: "Delete its servers first" });
			}
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				organizations: current.organizations.filter(
					({ id }) => id !== organizationId,
				),
				members: current.members.filter((member) => !isInside(member)),
			}));
		}),
		Plan: ({ organizationId }: { organizationId: string }) =>
			watch(({ organizations, servers }) => {
				const organization = organizations.find(
					({ id }) => id === organizationId,
				);
				if (organization === undefined) return null;
				const { plan: id } = organization;
				const { serverLimit } = plans[id];
				const { length: serverCount } = servers.filter(
					(server) => server.organizationId === organizationId,
				);
				return {
					id,
					serverLimit,
					serverCount,
					canChange: true,
					next: null,
				};
			}),
		ChangePlan: ({
			organizationId,
			plan,
		}: {
			organizationId: string;
			plan: PlanId;
		}) =>
			SubscriptionRef.update(state, (current) => ({
				...current,
				organizations: current.organizations.map((organization) =>
					organization.id === organizationId
						? { ...organization, plan }
						: organization,
				),
			})).pipe(Effect.as({ url: null })),
		OpenBilling: () =>
			new Unavailable({ message: "The demo has no card or invoices" }),
		Members: ({ organizationId }: { organizationId: string }) =>
			watch(({ members }) =>
				members.filter((member) => member.organizationId === organizationId),
			),
		SetMemberRole: Effect.fnUntraced(function* ({
			organizationId,
			userId,
			role,
		}: {
			organizationId: string;
			userId: string;
			role: Member["role"];
		}) {
			if (role === "member") yield* checkOtherOwner(organizationId, userId);
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				members: current.members.map((member) =>
					member.organizationId === organizationId && member.userId === userId
						? { ...member, role }
						: member,
				),
			}));
		}),
		RemoveMember: Effect.fnUntraced(function* ({
			organizationId,
			userId,
		}: {
			organizationId: string;
			userId: string;
		}) {
			yield* checkOtherOwner(organizationId, userId);
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				members: current.members.filter(
					(member) =>
						member.organizationId !== organizationId ||
						member.userId !== userId,
				),
			}));
		}),
		Invites: ({ organizationId }: { organizationId: string }) =>
			watch(({ invites }) =>
				invites.filter((invite) => invite.organizationId === organizationId),
			),
		CreateInvite: Effect.fnUntraced(function* ({
			organizationId,
		}: {
			organizationId: string;
		}) {
			const inviteId = SecureRandom.randomHexUnsafe(8);
			const now = yield* DateTime.now;
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				invites: [
					...current.invites,
					{
						id: inviteId,
						organizationId,
						inviter: demoUser.name,
						expiresAt: DateTime.add(now, { days: 7 }),
					},
				],
			}));
			return { inviteId, url: `https://foliumhq.com/invite/${inviteId}` };
		}),
		CancelInvite: ({ inviteId }: { inviteId: string }) =>
			SubscriptionRef.update(state, (current) => ({
				...current,
				invites: current.invites.filter(({ id }) => id !== inviteId),
			})),
		ReceivedInvite: ({ token }: { token: string }) => findInvite(token),
		AcceptInvite: Effect.fnUntraced(function* ({ token }: { token: string }) {
			const { organizationId } = yield* findInvite(token);
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				invites: current.invites.filter(({ id }) => id !== token),
				members: [...current.members, membership(organizationId, "member")],
			}));
			return { organizationId };
		}),
	};
};
