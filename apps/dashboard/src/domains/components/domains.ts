import type { Domain } from "@foliumhq/api/domain";
import { Service } from "@foliumhq/api/project";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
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

const DomainsMessage = UiSchema.TaggedEnum({
	UpdatedName: { name: Schema.String },
	SubmittedDomainForm: {},
	SucceededAddDomain: {},
	FailedAddDomain: { reason: Schema.String },
	ClickedConnect: { domainId: Schema.String },
	SucceededConnectDnsHost: { authorizeUrl: Schema.NullOr(Schema.String) },
	FailedConnectDnsHost: { reason: Schema.String },
	ClickedRemove: { domainId: Schema.String },
});

const DomainsNoDeps = Html.component({
	name: "Domains",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		name: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: DomainsMessage,
}).make({
	init: () => ({ name: "", error: null }),
	update: {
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
								onSuccess: () => DomainsMessage.SucceededAddDomain(),
								onFailure: (error) =>
									DomainsMessage.FailedAddDomain({
										reason: getFailure(error),
									}),
							}),
						),
					),
		SucceededAddDomain: ($) => $.evolve({ name: "" }),
		FailedAddDomain: ($, { reason }) => $.evolve({ error: reason }),
		ClickedConnect: ($, { domainId }) =>
			$.evolve({ error: null }).run(
				ConnectDnsHost.make({ domainId }).pipe(
					Command.match({
						onSuccess: ({ authorizeUrl }) =>
							DomainsMessage.SucceededConnectDnsHost({ authorizeUrl }),
						onFailure: (error) =>
							DomainsMessage.FailedConnectDnsHost({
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
							DomainsMessage.FailedAddDomain({
								reason: getFailure(error),
							}),
					}),
				),
			),
	},
	view: (h, { name, error }) =>
		h.div.class("domains").children(
			Form(h, {
				key: "form",
				onEmit: {
					Submitted: () => DomainsMessage.SubmittedDomainForm(),
				},
				view: (form) =>
					form.root(h.form.class("domains-form")).children(
						Input(h, {
							element: h.input.attrs({
								"aria-label": "Domain",
								placeholder: "example.com",
								autocomplete: "off",
								spellcheck: "false",
							}),
							props: { value: name },
							onUpdate: ({ value }) =>
								DomainsMessage.UpdatedName({ name: value }),
						}),
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(h.isRunning(AddDomain))
							.children("Add domain"),
					),
			}),
			error !== null &&
				h.p.class("form-error").attr("role", "alert").children(error),
			h.ul.class("domains-list").children(
				h.props.service.domains.map((domain) =>
					h.li.key(domain.id).children(
						h.div.class("domain").children(
							domain.name,
							h.span
								.class("row-end")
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
									onPress: DomainsMessage.ClickedRemove({
										domainId: domain.id,
									}),
								})
									.attr("aria-label", `Remove ${domain.name}`)
									.children("Remove"),
						),
						domain.error !== null &&
							h.p.class("form-error").children(domain.error),
						domain.status === "waiting-dns" &&
							domain.dnsHost === "cloudflare" &&
							h.div.class("domain-host").children(
								"Its DNS is on Cloudflare",
								Button(h, {
									size: "sm",
									class: "ml-auto",
									disabled: h.isRunning(ConnectDnsHost),
									onPress: DomainsMessage.ClickedConnect({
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
								.class("domain-records")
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
		),
});

export const Domains = DomainsNoDeps.pipe(
	Component.provide([
		AddDomain.layer,
		ConnectDnsHost.layer,
		RemoveDomain.layer,
	]),
);
