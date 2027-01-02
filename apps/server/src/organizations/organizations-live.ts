import { CurrentUser } from "@foliumhq/api/auth";
import { OrganizationsRpc } from "@foliumhq/api/organization";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, asc, eq, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { createWorkspace } from "../auth/create-workspace";
import { deleteCustomer } from "../billing/delete-customer";
import { findPlan } from "../billing/find-plan";
import { ServerConfig } from "../config";
import { hashToken } from "../daemon/hash-token";
import { invites, members, organizations, users } from "../db/auth-tables";
import { installTokens, servers } from "../db/deploy-tables";
import { projects } from "../db/project-tables";
import { holdAddresses } from "../domains/hold-addresses";
import { checkMember } from "../projects/find-owned";
import { checkOwner } from "./check-owner";
import { findInvite, isUsable } from "./find-invite";
import { checkOtherOwner, findMember } from "./find-member";

const cancelInvitesFrom = Effect.fn("cancelInvitesFrom")(function* (
	organizationId: string,
	inviterId: string,
) {
	const db = yield* Writer;
	yield* db
		.delete(invites)
		.where(
			and(
				eq(invites.organizationId, organizationId),
				eq(invites.inviterId, inviterId),
			),
		);
});

export const OrganizationsLive = LiveHandlers.toLayer(OrganizationsRpc)({
	CreateOrganization: Effect.fn("CreateOrganization")(function* ({ name }) {
		const db = yield* Writer;
		const { id: userId } = yield* CurrentUser;
		const organizationId = SecureRandom.uuidV4Unsafe();
		yield* db
			.insert(organizations)
			.values({ id: organizationId, slug: organizationId, name });
		yield* db.insert(members).values({
			id: SecureRandom.uuidV4Unsafe(),
			organizationId,
			userId,
			role: "owner",
		});
		return { organizationId };
	}),
	RenameOrganization: Effect.fn("RenameOrganization")(function* ({
		organizationId,
		name,
	}) {
		const db = yield* Writer;
		yield* checkOwner(organizationId);
		yield* db
			.update(organizations)
			.set({ name })
			.where(eq(organizations.id, organizationId));
	}),
	DeleteOrganization: Effect.fn("DeleteOrganization")(function* ({
		organizationId,
	}) {
		const db = yield* Writer;
		yield* checkOwner(organizationId);
		const [project] = yield* db
			.select()
			.from(projects)
			.where(eq(projects.organizationId, organizationId))
			.limit(1);
		if (project !== undefined) {
			return yield* new Unavailable({ message: "Delete its projects first" });
		}
		const [server] = yield* db
			.select()
			.from(servers)
			.where(eq(servers.organizationId, organizationId))
			.limit(1);
		if (server !== undefined) {
			return yield* new Unavailable({
				message:
					server.purgeAt === null
						? "Delete its servers first"
						: "Delete its servers for good first. That can take a minute",
			});
		}
		const plan = yield* findPlan(organizationId);
		if (plan !== null && (plan.next ?? plan).id !== "free") {
			return yield* new Unavailable({ message: "Cancel its plan first" });
		}
		const people = yield* db
			.delete(members)
			.where(eq(members.organizationId, organizationId))
			.returning();
		yield* holdAddresses(eq(projects.organizationId, organizationId));
		yield* db.delete(organizations).where(eq(organizations.id, organizationId));
		for (const { userId } of people) yield* createWorkspace(userId);
		if (plan !== null) yield* deleteCustomer.schedule({ organizationId });
	}),
	Members: Effect.fn("Members")(function* ({ organizationId }) {
		const db = yield* Reader;
		yield* checkMember(organizationId);
		return yield* db
			.select({
				userId: users.id,
				name: users.name,
				email: users.email,
				role: members.role,
			})
			.from(members)
			.innerJoin(users, eq(users.id, members.userId))
			.where(eq(members.organizationId, organizationId))
			.orderBy(asc(members.createdAt));
	}),
	SetMemberRole: Effect.fn("SetMemberRole")(function* ({
		organizationId,
		userId,
		role,
	}) {
		const db = yield* Writer;
		yield* checkOwner(organizationId);
		const member = yield* findMember(organizationId, userId);
		if (member.role === role) return;
		if (member.role === "owner") {
			yield* checkOtherOwner(member);
			yield* cancelInvitesFrom(organizationId, userId);
		}
		yield* db.update(members).set({ role }).where(eq(members.id, member.id));
	}),
	RemoveMember: Effect.fn("RemoveMember")(function* ({
		organizationId,
		userId,
	}) {
		const db = yield* Writer;
		const { id: currentId } = yield* CurrentUser;
		if (userId === currentId) yield* checkMember(organizationId);
		else yield* checkOwner(organizationId);
		const member = yield* findMember(organizationId, userId);
		if (member.role === "owner") yield* checkOtherOwner(member);
		yield* cancelInvitesFrom(organizationId, userId);
		yield* db
			.delete(installTokens)
			.where(eq(installTokens.organizationId, organizationId));
		yield* db.delete(members).where(eq(members.id, member.id));
		yield* createWorkspace(userId);
	}),
	Invites: Effect.fn("Invites")(function* ({ organizationId }) {
		const db = yield* Reader;
		yield* checkMember(organizationId);
		const rows = yield* db
			.select({
				id: invites.id,
				inviter: users.name,
				expiresAt: invites.expiresAt,
			})
			.from(invites)
			.innerJoin(users, eq(users.id, invites.inviterId))
			.where(and(eq(invites.organizationId, organizationId), isUsable))
			.orderBy(asc(invites.createdAt));
		return rows.map((row) => ({
			...row,
			expiresAt: DateTime.fromDateUnsafe(row.expiresAt),
		}));
	}),
	CreateInvite: Effect.fn("CreateInvite")(function* ({ organizationId }) {
		const db = yield* Writer;
		yield* checkOwner(organizationId);
		const { id: inviterId } = yield* CurrentUser;
		const { publicUrl } = yield* Effect.orDie(ServerConfig);
		const token = SecureRandom.randomHexUnsafe(24);
		const [invite] = yield* db
			.insert(invites)
			.values({
				id: hashToken(token),
				organizationId,
				inviterId,
				expiresAt: sql`now() + interval '7 days'`,
			})
			.returning();
		if (invite === undefined) return yield* Effect.die("No invite was saved");
		return {
			inviteId: invite.id,
			url: `${publicUrl.origin}/invite/${token}`,
		};
	}),
	CancelInvite: Effect.fn("CancelInvite")(function* ({
		organizationId,
		inviteId,
	}) {
		const db = yield* Writer;
		yield* checkOwner(organizationId);
		yield* db
			.delete(invites)
			.where(
				and(
					eq(invites.id, inviteId),
					eq(invites.organizationId, organizationId),
				),
			);
	}),
	ReceivedInvite: ({ token }) => findInvite(token),
	AcceptInvite: Effect.fn("AcceptInvite")(function* ({ token }) {
		const db = yield* Writer;
		const { id: userId } = yield* CurrentUser;
		const { id, organizationId } = yield* findInvite(token);
		const [joined] = yield* db
			.select()
			.from(members)
			.where(
				and(
					eq(members.organizationId, organizationId),
					eq(members.userId, userId),
				),
			);
		if (joined !== undefined) return { organizationId };
		yield* db.delete(invites).where(eq(invites.id, id));
		yield* db.insert(members).values({
			id: SecureRandom.uuidV4Unsafe(),
			organizationId,
			userId,
			role: "member",
		});
		return { organizationId };
	}),
});
