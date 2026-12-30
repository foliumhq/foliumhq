import { OrganizationName } from "@foliumhq/api/organization";
import { buttonVariants } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Option, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Input } from "effect/ui/kit";
import { AppRoute } from "#routes";
import { CreateOrganization } from "../commands/create-organization";

const Navigation = Router.navigable(AppRoute);

const NewOrganizationDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	UpdatedName: { name: Schema.String },
	SubmittedName: {},
	SucceededCreateOrganization: { organizationId: Schema.String },
	FailedCreateOrganization: {},
});

const NewOrganizationDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const NewOrganizationDialogNoDeps = Html.component({
	name: "NewOrganizationDialog",
	model: Schema.Struct({ name: Schema.String, hasFailed: Schema.Boolean }),
	message: NewOrganizationDialogMessage,
	events: NewOrganizationDialogEvents,
}).make({
	init: () => ({ name: "", hasFailed: false }),
	update: {
		RequestedCloseDialog: ($) =>
			$.emit(NewOrganizationDialogEvents.RequestedClose()),
		UpdatedName: ($, { name }) => $.evolve({ name }),
		SubmittedName: ($) =>
			Option.match(Schema.decodeOption(OrganizationName)($.model.name.trim()), {
				onNone: () => $.model,
				onSome: (name) =>
					$.evolve({ hasFailed: false }).run(
						CreateOrganization.make({ name }).pipe(
							Command.match({
								onSuccess: ({ organizationId }) =>
									NewOrganizationDialogMessage.SucceededCreateOrganization({
										organizationId,
									}),
								onFailure: () =>
									NewOrganizationDialogMessage.FailedCreateOrganization(),
							}),
						),
					),
			}),
		SucceededCreateOrganization: ($, { organizationId }) =>
			$.run(
				Navigation.Organization.push({ params: { id: organizationId } }).pipe(
					Command.asNoop,
				),
			),
		FailedCreateOrganization: ($) => $.evolve({ hasFailed: true }),
	},
	view: (h, { name, hasFailed }) =>
		Dialog(h, {
			key: "new-organization",
			title: "New organization",
			isOpen: true,
			onRequestClose: NewOrganizationDialogMessage.RequestedCloseDialog(),
			children: [
				h.form
					.class("dialog-form")
					.on("submit", NewOrganizationDialogMessage.SubmittedName())
					.children(
						Input(h, {
							element: h.input.attrs({
								"aria-label": "Organization name",
								placeholder: "Name",
								autocomplete: "off",
								maxlength: "60",
								required: "",
							}),
							props: { value: name },
							onUpdate: ({ value }) =>
								NewOrganizationDialogMessage.UpdatedName({ name: value }),
						}),
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(h.isRunning(CreateOrganization))
							.children("Create"),
					),
				hasFailed &&
					h.p
						.class("form-error")
						.attr("role", "alert")
						.children("Couldn’t reach Folium. Try again."),
			],
		}),
});

export const NewOrganizationDialog = NewOrganizationDialogNoDeps.pipe(
	Component.provide(CreateOrganization.layer),
);
