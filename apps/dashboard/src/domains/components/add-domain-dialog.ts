import type { Domain } from "@foliumhq/api/domain";
import { Service } from "@foliumhq/api/project";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import {
	StatusDot,
	type StatusDotProps,
} from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, Input } from "effect/ui/kit";
import { OpenUrl } from "#components/open-url";
import { AddDomain } from "../commands/add-domain";
import { ConnectDnsHost } from "../commands/connect-dns-host";
import { RemoveDomain } from "../commands/remove-domain";

const domainStatuses: Record<Domain["status"], string> = {
	"waiting-dns": "Waiting for DNS",
	issuing: "Getting the certificate",
	live: "Live",
	failed: "Failed",
};

const domainDots: Record<Domain["status"], StatusDotProps["status"]> = {
	"waiting-dns": "pending",
	issuing: "pending",
	live: "online",
	failed: "failed",
};

function getFailure(error: {
	readonly _tag: string;
	readonly message?: string;
}) {
	if (error._tag === "DomainTaken") return "That domain is already in use.";
	return error._tag === "Unavailable" && error.message !== undefined
		? error.message
		: "Couldn’t reach Folium. Try again.";
}

const AddDomainDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ChangedService: {},
	UpdatedName: { name: Schema.String },
	SubmittedDomainForm: {},
	SucceededAddDomain: { domainId: Schema.String },
	FailedAddDomain: { reason: Schema.String },
	ClickedConnect: { domainId: Schema.String },
	SucceededConnectDnsHost: { authorizeUrl: Schema.NullOr(Schema.String) },
	FailedConnectDnsHost: { reason: Schema.String },
	ClickedRemove: { domainId: Schema.String },
});

const AddDomainDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const AddDomainDialogNoDeps = Html.component({
	name: "AddDomainDialog",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		name: Schema.String,
		domainId: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: AddDomainDialogMessage,
	events: AddDomainDialogEvents,
}).make({
	init: () => ({ name: "", domainId: null, error: null }),
	onPropsChange: () => AddDomainDialogMessage.ChangedService(),
	update: {
		ChangedService: ($) => {
			const domain = $.props.service.domains.find(
				({ id }) => id === $.model.domainId,
			);
			return domain?.status === "live"
				? $.emit(AddDomainDialogEvents.RequestedClose())
				: $.model;
		},
		RequestedCloseDialog: ($) => $.emit(AddDomainDialogEvents.RequestedClose()),
		UpdatedName: ($, { name }) => $.evolve({ name, error: null }),
		SubmittedDomainForm: ($) =>
			$.model.name.trim() === ""
				? $.model
				: $.run(
						AddDomain.make({
							serviceId: $.props.service.id,
							name: $.model.name.trim(),
						}).pipe(
							Command.match({
								onSuccess: ({ domainId }) =>
									AddDomainDialogMessage.SucceededAddDomain({ domainId }),
								onFailure: (error) =>
									AddDomainDialogMessage.FailedAddDomain({
										reason: getFailure(error),
									}),
							}),
						),
					),
		SucceededAddDomain: ($, { domainId }) => $.evolve({ domainId, name: "" }),
		FailedAddDomain: ($, { reason }) => $.evolve({ error: reason }),
		ClickedConnect: ($, { domainId }) =>
			$.evolve({ error: null }).run(
				ConnectDnsHost.make({ domainId }).pipe(
					Command.match({
						onSuccess: ({ authorizeUrl }) =>
							AddDomainDialogMessage.SucceededConnectDnsHost({ authorizeUrl }),
						onFailure: (error) =>
							AddDomainDialogMessage.FailedConnectDnsHost({
								reason: getFailure(error),
							}),
					}),
				),
			),
		SucceededConnectDnsHost: ($, { authorizeUrl }) =>
			authorizeUrl === null
				? $.model
				: $.run(
						OpenUrl.make({ url: authorizeUrl, target: "_blank" }).pipe(
							Command.asNoop,
						),
					),
		FailedConnectDnsHost: ($, { reason }) => $.evolve({ error: reason }),
		ClickedRemove: ($, { domainId }) =>
			$.evolve({ error: null }).run(
				RemoveDomain.make({ domainId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							AddDomainDialogMessage.FailedAddDomain({
								reason: getFailure(error),
							}),
					}),
				),
			),
	},
	view: (h, { name, error }) =>
		Dialog(h, {
			key: "add-domain",
			title: "Domains",
			isOpen: true,
			onRequestClose: AddDomainDialogMessage.RequestedCloseDialog(),
			children: [
				Form(h, {
					key: "form",
					onEmit: {
						Submitted: () => AddDomainDialogMessage.SubmittedDomainForm(),
					},
					view: (form) =>
						form.root(h.form.class("dialog-form")).children(
							Input(h, {
								element: h.input.attrs({
									"aria-label": "Domain",
									placeholder: "example.com",
									autocomplete: "off",
									spellcheck: "false",
								}),
								props: { value: name },
								onUpdate: ({ value }) =>
									AddDomainDialogMessage.UpdatedName({ name: value }),
							}),
							h.button
								.class(buttonVariants({ size: "sm" }))
								.attr("type", "submit")
								.disabled(h.isRunning(AddDomain))
								.children("Add"),
						),
				}),
				error !== null &&
					h.p.class("dialog-error").attr("role", "alert").children(error),
				h.ul.class("dialog-domains").children(
					h.props.service.domains.map((domain) =>
						h.li.key(domain.id).children(
							h.div.class("dialog-domain").children(
								domain.name,
								h.span
									.class("dialog-row-end")
									.attr("role", "status")
									.children(
										StatusDot(h, { status: domainDots[domain.status] }),
										domainStatuses[domain.status],
									),
								!domain.isFolium &&
									Button(h, {
										variant: "ghost",
										size: "none",
										class: "text-[13px]",
										disabled: h.isRunning(RemoveDomain),
										onPress: AddDomainDialogMessage.ClickedRemove({
											domainId: domain.id,
										}),
									})
										.attr("aria-label", `Remove ${domain.name}`)
										.children("Remove"),
							),
							domain.error !== null &&
								h.p.class("dialog-error").children(domain.error),
							domain.status === "waiting-dns" &&
								domain.dnsHost === "cloudflare" &&
								h.div.class("dialog-host").children(
									"Its DNS is on Cloudflare",
									Button(h, {
										size: "sm",
										class: "ml-auto",
										disabled: h.isRunning(ConnectDnsHost),
										onPress: AddDomainDialogMessage.ClickedConnect({
											domainId: domain.id,
										}),
									}).children("Connect Cloudflare"),
								),
							domain.status === "waiting-dns" &&
								h.h3(
									domain.dnsHost === null
										? "Add this where you manage its DNS"
										: "Or add this yourself",
								),
							domain.status === "waiting-dns" &&
								h.table
									.class("dialog-records")
									.children(
										h.tbody(
											domain.records.map((record) =>
												h.tr
													.key(`${record.type}-${record.name}`)
													.children(
														h.td(record.type),
														h.td(record.name),
														h.td(record.value),
													),
											),
										),
									),
						),
					),
				),
			],
		}),
});

export const AddDomainDialog = AddDomainDialogNoDeps.pipe(
	Component.provide([
		AddDomain.layer,
		ConnectDnsHost.layer,
		RemoveDomain.layer,
	]),
);
