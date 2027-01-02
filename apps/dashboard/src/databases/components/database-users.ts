import {
	type DatabaseUser,
	DatabaseUserName,
	NewUserAccess,
} from "@foliumhq/api/database";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronDown, Plus } from "lucide";
import { AddDatabaseUser } from "../commands/add-database-user";
import { RemoveDatabaseUser } from "../commands/remove-database-user";
import { getQueryError } from "../get-query-error";
import { ListUsers } from "../queries/list-users";
import { CopyLine } from "./copy-line";

const accessLabels: Record<DatabaseUser["access"], string> = {
	admin: "Everything",
	write: "Read and write",
	read: "Read only",
	custom: "Set with SQL",
};

const DatabaseUsersMessage = UiSchema.TaggedEnum({
	ClickedUser: { name: Schema.String },
	ClickedNew: {},
	UpdatedName: { name: Schema.String },
	ChangedAccess: { access: NewUserAccess },
	SubmittedUser: {},
	SucceededAddUser: { name: Schema.String, url: Schema.String },
	ClickedRemove: { name: Schema.String },
	SucceededRemoveUser: {},
	FailedRequest: { reason: Schema.String },
});

const DatabaseUsersNoDeps = Html.component({
	name: "DatabaseUsers",
	props: Schema.Struct({ serviceId: Schema.String }),
	model: Schema.Struct({
		selected: Schema.NullOr(Schema.String),
		name: Schema.String,
		access: NewUserAccess,
		added: Schema.NullOr(
			Schema.Struct({ name: Schema.String, url: Schema.String }),
		),
		error: Schema.NullOr(Schema.String),
	}),
	message: DatabaseUsersMessage,
	queries: {
		users: {
			query: ListUsers,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
	},
}).make({
	init: () => ({
		selected: null,
		name: "",
		access: "read" as const,
		added: null,
		error: null,
	}),
	update: {
		ClickedUser: ($, { name }) => $.evolve({ selected: name, error: null }),
		ClickedNew: ($) => $.evolve({ selected: null, error: null }),
		UpdatedName: ($, { name }) => $.evolve({ name, error: null }),
		ChangedAccess: ($, { access }) => $.evolve({ access }),
		SubmittedUser: ($) => {
			const { name, access } = $.model;
			if (!Schema.is(DatabaseUserName)(name)) {
				return $.evolve({
					error: "Use small letters, numbers and _, starting with a letter.",
				});
			}
			return $.evolve({ error: null }).run(
				AddDatabaseUser.make({
					serviceId: $.props.serviceId,
					name,
					access,
				}).pipe(
					Command.match({
						onSuccess: ({ url }) =>
							DatabaseUsersMessage.SucceededAddUser({ name, url }),
						onFailure: (error) =>
							DatabaseUsersMessage.FailedRequest({
								reason: getQueryError(error),
							}),
					}),
				),
			);
		},
		SucceededAddUser: ($, added) =>
			$.evolve({ added, selected: added.name, name: "" }),
		ClickedRemove: ($, { name }) =>
			$.evolve({ error: null }).run(
				RemoveDatabaseUser.make({ serviceId: $.props.serviceId, name }).pipe(
					Command.match({
						onSuccess: () => DatabaseUsersMessage.SucceededRemoveUser(),
						onFailure: (error) =>
							DatabaseUsersMessage.FailedRequest({
								reason: getQueryError(error),
							}),
					}),
				),
			),
		SucceededRemoveUser: ($) => $.evolve({ selected: null, added: null }),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { selected, name, access, added, error }) => {
		const { users } = h.queries;
		if (AsyncResult.isFailure(users)) {
			const reason = AsyncResult.builder(users)
				.onError(getQueryError)
				.orElse(() => null);
			return h.p
				.class("drawer-pane form-error")
				.attr("role", "alert")
				.children(reason);
		}
		if (!AsyncResult.isSuccess(users)) return h.div.class("drawer-split");

		const shown = users.value.find((user) => user.name === selected);
		const alert =
			error !== null &&
			h.p.class("form-error").attr("role", "alert").children(error);

		return h.div.class("drawer-split").children(
			h.div
				.class("drawer-items")
				.attrs({ role: "group", "aria-label": "Users" })
				.children(
					users.value.map((user) =>
						h.button
							.key(user.name)
							.attrs({
								type: "button",
								"aria-current": user === shown ? "true" : undefined,
							})
							.on("click", DatabaseUsersMessage.ClickedUser(user))
							.children(h.code(user.name)),
					),
					h.button
						.attrs({
							type: "button",
							"aria-current": shown === undefined ? "true" : undefined,
						})
						.on("click", DatabaseUsersMessage.ClickedNew())
						.children(Icon(h, { icon: Plus }), "New user"),
				),
			shown === undefined
				? h.form
						.key("new")
						.class("drawer-pane")
						.on("submit", DatabaseUsersMessage.SubmittedUser())
						.children(
							h.div.class("port-fields").children(
								h.label.children(
									"Name",
									h.input
										.attrs({
											required: "",
											placeholder: "reports",
											autocomplete: "off",
											autocapitalize: "off",
											spellcheck: "false",
										})
										.value(name)
										.on("input", ({ value }) =>
											DatabaseUsersMessage.UpdatedName({ name: value }),
										),
								),
								h.div.class("dialog-select").children(
									h.select
										.attr("aria-label", "Access")
										.value(access)
										.on("change", ({ value }) =>
											DatabaseUsersMessage.ChangedAccess({
												access: value === "write" ? "write" : "read",
											}),
										)
										.children(
											NewUserAccess.literals.map((option) =>
												h.option
													.key(option)
													.attr("value", option)
													.children(accessLabels[option]),
											),
										),
									Icon(h, { icon: ChevronDown }),
								),
							),
							h.div.class("drawer-pane-actions").children(
								h.button
									.class(buttonVariants({ size: "sm" }))
									.attr("type", "submit")
									.disabled(h.isRunning(AddDatabaseUser))
									.children("Add user"),
								alert,
							),
						)
				: h.div
						.key(shown.name)
						.class("drawer-pane")
						.children(
							h.div.class("domain").children(
								h.h3(shown.name),
								h.span(accessLabels[shown.access]),
								shown.access !== "admin" &&
									Button(h, {
										variant: "ghost",
										size: "sm",
										class: "ml-auto",
										disabled: h.isRunning(RemoveDatabaseUser),
										onPress: DatabaseUsersMessage.ClickedRemove(shown),
									}).children("Remove"),
							),
							alert,
							added?.name === shown.name && [
								h.p
									.class("drawer-pane-label")
									.children("Copy its URL now. It won’t be shown again"),
								CopyLine(h, { key: "url", props: { text: added.url } }),
							],
						),
		);
	},
});

export const DatabaseUsers = DatabaseUsersNoDeps.pipe(
	Component.provide([
		ListUsers.layer,
		AddDatabaseUser.layer,
		RemoveDatabaseUser.layer,
	]),
);
