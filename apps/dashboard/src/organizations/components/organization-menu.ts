import { OrganizationName, Role } from "@foliumhq/api/organization";
import { Icon } from "@foliumhq/ui/components/icon";
import { Layer, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Popover } from "effect/ui/kit";
import {
	Check,
	ChevronsUpDown,
	CreditCard,
	Pencil,
	Plus,
	Trash2,
	Users,
} from "lucide";
import { PlanDialog } from "#plans/components/plan-dialog";
import { WatchPlan } from "#plans/queries/watch-plan";
import { AppRoute } from "#routes";
import { WatchSession } from "#session/queries/watch-session";
import { RenameOrganization } from "../commands/rename-organization";
import { DeleteOrganizationDialog } from "./delete-organization-dialog";
import { MembersDialog } from "./members-dialog";
import { NewOrganizationDialog } from "./new-organization-dialog";

const NameRef = Html.ref("OrganizationName", "input");

const OrganizationMenuMessage = UiSchema.TaggedEnum({
	RequestedOpenMenu: {},
	RequestedCloseMenu: {},
	ClickedNew: {},
	ClickedMembers: {},
	ClickedPlan: {},
	ClickedRename: {},
	UpdatedName: { name: Schema.String },
	SubmittedName: {},
	CancelledRename: {},
	FailedRenameOrganization: { reason: Schema.String },
	ClickedDelete: {},
	RequestedCloseDialog: {},
});

const OrganizationMenuEvents = UiSchema.TaggedEnum({
	StartedRename: {},
	FailedRename: { reason: Schema.String },
});

const OrganizationMenuNoDeps = Html.component({
	name: "OrganizationMenu",
	props: Schema.Struct({
		organization: Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			role: Role,
		}),
	}),
	model: Schema.Struct({
		mode: Schema.Literals([
			"closed",
			"menu",
			"new",
			"members",
			"plan",
			"rename",
			"delete",
		]),
		name: Schema.String,
	}),
	message: OrganizationMenuMessage,
	events: OrganizationMenuEvents,
	queries: {
		session: { query: WatchSession, args: () => ({}) },
		plan: {
			query: WatchPlan,
			args: ({ props }) => ({ organizationId: props.organization.id }),
		},
	},
}).make({
	init: () => ({ mode: "closed", name: "" }),
	update: {
		RequestedOpenMenu: ($) => $.evolve({ mode: "menu" }),
		RequestedCloseMenu: ($) =>
			$.model.mode === "menu" ? $.evolve({ mode: "closed" }) : $.model,
		ClickedNew: ($) => $.evolve({ mode: "new" }),
		ClickedMembers: ($) => $.evolve({ mode: "members" }),
		ClickedPlan: ($) => $.evolve({ mode: "plan" }),
		ClickedRename: ($) =>
			$.evolve({ mode: "rename", name: $.props.organization.name })
				.emit(OrganizationMenuEvents.StartedRename())
				.run(HtmlCommand.Focus.make({ ref: NameRef }).pipe(Command.asNoop)),
		UpdatedName: ($, { name }) => $.evolve({ name }),
		SubmittedName: ($) => {
			if ($.model.mode !== "rename") return $.model;
			const { organization } = $.props;
			const closed = $.evolve({ mode: "closed" });
			const name = Schema.decodeOption(OrganizationName)($.model.name.trim());
			if (Option.isNone(name) || name.value === organization.name) {
				return closed;
			}
			return closed.run(
				RenameOrganization.make({
					organizationId: organization.id,
					name: name.value,
				}).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							OrganizationMenuMessage.FailedRenameOrganization({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			);
		},
		CancelledRename: ($) => $.evolve({ mode: "closed" }),
		FailedRenameOrganization: ($, { reason }) =>
			$.emit(OrganizationMenuEvents.FailedRename({ reason })),
		ClickedDelete: ($) => $.evolve({ mode: "delete" }),
		RequestedCloseDialog: ($) => $.evolve({ mode: "closed" }),
	},
	view: (h, { mode, name }) => {
		const { organization } = h.props;
		const session = AsyncResult.isSuccess(h.queries.session)
			? h.queries.session.value
			: null;
		const plan = AsyncResult.isSuccess(h.queries.plan)
			? h.queries.plan.value
			: null;

		if (mode === "rename") {
			return h.form
				.key("rename")
				.class("project-rename")
				.on("submit", OrganizationMenuMessage.SubmittedName())
				.children(
					h.input
						.ref(NameRef)
						.attrs({
							"aria-label": "Organization name",
							autocomplete: "off",
							maxlength: "60",
						})
						.value(name)
						.on("input", ({ value }) =>
							OrganizationMenuMessage.UpdatedName({ name: value }),
						)
						.on("blur", OrganizationMenuMessage.SubmittedName())
						.on("keydown", ({ key }) =>
							key === "Escape"
								? OrganizationMenuMessage.CancelledRename()
								: undefined,
						),
				);
		}

		return h.div
			.key("menu")
			.class("contents")
			.children(
				Popover(h, {
					key: "popover",
					props: { open: mode === "menu", align: "start", sideOffset: 6 },
					onEmit: {
						RequestedOpen: () => OrganizationMenuMessage.RequestedOpenMenu(),
						RequestedClose: () => OrganizationMenuMessage.RequestedCloseMenu(),
						Settled: () => undefined,
					},
					view: (popover) =>
						h.div.class("contents").children(
							popover
								.trigger({ element: h.button.class("project-switch") })
								.children(
									h.span(organization.name),
									Icon(h, { icon: ChevronsUpDown }),
								),
							popover.portal(h.div)?.children(
								popover.positioner(h.div).children(
									popover
										.popup(h.div.class("project-menu"))
										.attr("aria-label", "Organizations")
										.children(
											h.div.class("menu-projects").children(
												session?.organizations.map(({ id, name }) =>
													h.a
														.key(id)
														.class("menu-row")
														.attrs({
															href: AppRoute.Organization.href({
																params: { id },
															}),
															"aria-current":
																id === organization.id ? "page" : undefined,
														})
														.on(
															"click",
															OrganizationMenuMessage.RequestedCloseMenu(),
														)
														.children(
															h.span(name),
															id === organization.id &&
																Icon(h, { icon: Check, class: "ml-auto" }),
														),
												),
											),
											h.div.class("menu-actions").children(
												h.button
													.class("menu-row")
													.attr("type", "button")
													.on("click", OrganizationMenuMessage.ClickedNew())
													.children(
														Icon(h, { icon: Plus }),
														"New organization",
													),
											),
											h.div.class("menu-actions").children(
												h.button
													.class("menu-row")
													.attr("type", "button")
													.on("click", OrganizationMenuMessage.ClickedMembers())
													.children(Icon(h, { icon: Users }), "Members"),
												organization.role === "owner" &&
													plan !== null &&
													h.button
														.key("plan")
														.class("menu-row")
														.attr("type", "button")
														.on("click", OrganizationMenuMessage.ClickedPlan())
														.children(Icon(h, { icon: CreditCard }), "Plan"),
												organization.role === "owner" &&
													h.button
														.key("rename")
														.class("menu-row")
														.attr("type", "button")
														.on(
															"click",
															OrganizationMenuMessage.ClickedRename(),
														)
														.children(
															Icon(h, { icon: Pencil }),
															h.span(`Rename ${organization.name}`),
														),
												organization.role === "owner" &&
													h.button
														.key("delete")
														.class("menu-row")
														.attr("type", "button")
														.on(
															"click",
															OrganizationMenuMessage.ClickedDelete(),
														)
														.children(
															Icon(h, { icon: Trash2 }),
															h.span(`Delete ${organization.name}`),
														),
											),
										),
								),
							),
						),
				}),
				mode === "new" &&
					NewOrganizationDialog(h, {
						key: "new",
						onEmit: {
							RequestedClose: () =>
								OrganizationMenuMessage.RequestedCloseDialog(),
						},
					}),
				mode === "members" &&
					session !== null &&
					MembersDialog(h, {
						key: "members",
						props: { organization, userId: session.user.id },
						onEmit: {
							RequestedClose: () =>
								OrganizationMenuMessage.RequestedCloseDialog(),
						},
					}),
				mode === "plan" &&
					plan !== null &&
					PlanDialog(h, {
						key: "plan",
						props: { organizationId: organization.id, plan },
						onEmit: {
							RequestedClose: () =>
								OrganizationMenuMessage.RequestedCloseDialog(),
						},
					}),
				mode === "delete" &&
					DeleteOrganizationDialog(h, {
						key: "delete",
						props: { id: organization.id, name: organization.name },
						onEmit: {
							RequestedClose: () =>
								OrganizationMenuMessage.RequestedCloseDialog(),
						},
					}),
			);
	},
});

export const OrganizationMenu = OrganizationMenuNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(
			WatchSession.layer,
			WatchPlan.layer,
			RenameOrganization.layer,
		),
	),
);
