import type { Domain } from "@foliumhq/api/domain";
import { Service } from "@foliumhq/api/project";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import {
	StatusDot,
	type StatusDotProps,
} from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ArrowUpRight, Check, Copy, Plus } from "lucide";
import { ConfirmDialog } from "#components/confirm-dialog";
import { CopyText } from "#components/copy-text";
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
	ClickedDomain: { domainId: Schema.String },
	ClickedNew: {},
	UpdatedName: { name: Schema.String },
	SubmittedDomainForm: {},
	SucceededAddDomain: { domainId: Schema.String },
	FailedRequest: { reason: Schema.String },
	ClickedConnect: { domainId: Schema.String },
	SucceededConnectDnsHost: { authorizeUrl: Schema.NullOr(Schema.String) },
	ClickedRemove: { domainId: Schema.String },
	ClickedRemoveAddress: { domainId: Schema.String },
	RequestedCloseRemove: {},
	ClickedCopy: { text: Schema.String },
	CompletedCopy: { copied: Schema.NullOr(Schema.String) },
});

const DomainsNoDeps = Html.component({
	name: "Domains",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		selected: Schema.NullOr(Schema.String),
		removing: Schema.NullOr(Schema.String),
		name: Schema.String,
		copied: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: DomainsMessage,
}).make({
	init: ({ props }) => ({
		selected:
			props.service.domains.find(({ status }) => status !== "live")?.id ?? null,
		removing: null,
		name: "",
		copied: null,
		error: null,
	}),
	update: {
		ClickedDomain: ($, { domainId }) =>
			$.evolve({ selected: domainId, error: null }),
		ClickedNew: ($) => $.evolve({ selected: null, error: null }),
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
									DomainsMessage.SucceededAddDomain({ domainId }),
								onFailure: (error) =>
									DomainsMessage.FailedRequest({ reason: getFailure(error) }),
							}),
						),
					),
		SucceededAddDomain: ($, { domainId }) =>
			$.evolve({ selected: domainId, name: "" }),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
		ClickedConnect: ($, { domainId }) =>
			$.evolve({ error: null }).run(
				ConnectDnsHost.make({ domainId }).pipe(
					Command.match({
						onSuccess: ({ authorizeUrl }) =>
							DomainsMessage.SucceededConnectDnsHost({ authorizeUrl }),
						onFailure: (error) =>
							DomainsMessage.FailedRequest({ reason: getFailure(error) }),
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
		ClickedRemove: ($, { domainId }) =>
			$.evolve({ error: null }).run(
				RemoveDomain.make({ domainId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							DomainsMessage.FailedRequest({ reason: getFailure(error) }),
					}),
				),
			),
		ClickedRemoveAddress: ($, { domainId }) =>
			$.evolve({ removing: domainId, error: null }),
		RequestedCloseRemove: ($) => $.evolve({ removing: null, error: null }),
		ClickedCopy: ($, { text }) =>
			$.run(
				CopyText.make({ text }).pipe(
					Command.map((isCopied) =>
						DomainsMessage.CompletedCopy({ copied: isCopied ? text : null }),
					),
				),
			),
		CompletedCopy: ($, { copied }) => $.evolve({ copied }),
	},
	view: (h, { selected, removing, name, copied, error }) => {
		const {
			name: serviceName,
			domains,
			publicPorts,
			isServing,
		} = h.props.service;
		const domain = domains.find(({ id }) => id === selected);
		const isPublicElsewhere =
			publicPorts.length > 0 ||
			domains.some(({ id, status }) => id !== selected && status === "live");
		const alert =
			error !== null &&
			h.p.class("form-error").attr("role", "alert").children(error);

		return h.div.class("drawer-split").children(
			h.div
				.class("drawer-items")
				.attrs({ role: "group", "aria-label": "Domains" })
				.children(
					domains.map(({ id, name: domainName, status }) =>
						h.button
							.key(id)
							.attrs({
								type: "button",
								"aria-current": id === selected ? "true" : undefined,
							})
							.on("click", DomainsMessage.ClickedDomain({ domainId: id }))
							.children(
								domainName,
								StatusDot(h, { status: domainDots[status], class: "ml-auto" }),
							),
					),
					h.button
						.attrs({
							type: "button",
							"aria-current": domain === undefined ? "true" : undefined,
						})
						.on("click", DomainsMessage.ClickedNew())
						.children(Icon(h, { icon: Plus }), "New domain"),
				),
			domain === undefined
				? h.form
						.key("new")
						.class("drawer-pane")
						.on("submit", DomainsMessage.SubmittedDomainForm())
						.children(
							h.label.children(
								"Domain",
								h.input
									.attrs({
										required: "",
										placeholder: "example.com",
										autocomplete: "off",
										autocapitalize: "off",
										spellcheck: "false",
									})
									.value(name)
									.on("input", ({ value }) =>
										DomainsMessage.UpdatedName({ name: value }),
									),
							),
							h.div.class("drawer-pane-actions").children(
								h.button
									.class(buttonVariants({ size: "sm" }))
									.attr("type", "submit")
									.disabled(h.isRunning(AddDomain))
									.children("Add domain"),
								alert,
							),
						)
				: h.div
						.key(domain.id)
						.class("drawer-pane")
						.children(
							h.div.class("domain").children(
								h.h3(domain.name),
								h.span
									.attr("role", "status")
									.children(
										StatusDot(h, { status: domainDots[domain.status] }),
										domainStatuses[domain.status],
									),
								Button(h, {
									variant: "ghost",
									size: "sm",
									class: "ml-auto",
									disabled: h.isRunning(RemoveDomain),
									onPress: domain.isFolium
										? DomainsMessage.ClickedRemoveAddress({
												domainId: domain.id,
											})
										: DomainsMessage.ClickedRemove({ domainId: domain.id }),
								}).children("Remove"),
							),
							removing === domain.id &&
								ConfirmDialog(h, {
									key: "remove-address",
									title: `Remove ${domain.name}?`,
									action: "Remove",
									error,
									isRunning: h.isRunning(RemoveDomain),
									onConfirm: DomainsMessage.ClickedRemove({
										domainId: domain.id,
									}),
									onRequestClose: DomainsMessage.RequestedCloseRemove(),
									children: [
										h.p
											.class("dialog-text")
											.children(
												isPublicElsewhere
													? "For 30 days, only you can add this address back."
													: `${serviceName} goes private. For 30 days, only you can add this address back.`,
											),
									],
								}),
							domain.error !== null &&
								h.p.class("form-error").children(domain.error),
							removing !== domain.id && alert,
							isServing &&
								domain.status === "live" &&
								ButtonLink(h, {
									href: `https://${domain.name}`,
									variant: "outline",
									size: "sm",
								})
									.attrs({ target: "_blank", rel: "noreferrer" })
									.children("Open", Icon(h, { icon: ArrowUpRight })),
							domain.status === "waiting-dns" &&
								domain.dnsHost === "cloudflare" && [
									h.p
										.class("drawer-pane-label")
										.children("Its DNS is on Cloudflare"),
									Button(h, {
										variant: "outline",
										size: "sm",
										disabled: h.isRunning(ConnectDnsHost),
										onPress: DomainsMessage.ClickedConnect({
											domainId: domain.id,
										}),
									}).children("Connect Cloudflare"),
								],
							domain.status === "waiting-dns" && [
								h.p
									.class("drawer-pane-label")
									.children(
										domain.dnsHost === null
											? "Add this where you manage its DNS"
											: "Or add this yourself",
									),
								h.table.class("domain-records").children(
									h.tbody(
										domain.records.map((record) =>
											h.tr.key(`${record.type}-${record.name}`).children(
												h.td(record.type),
												h.td(record.name),
												h.td(record.value),
												h.td(
													Button(h, {
														variant: "ghost",
														size: "icon",
														onPress: DomainsMessage.ClickedCopy({
															text: record.value,
														}),
													})
														.attr(
															"aria-label",
															`Copy the ${record.type} record for ${record.name}`,
														)
														.children(
															Icon(h, {
																icon: copied === record.value ? Check : Copy,
															}),
														),
												),
											),
										),
									),
								),
							],
						),
		);
	},
});

export const Domains = DomainsNoDeps.pipe(
	Component.provide([
		AddDomain.layer,
		ConnectDnsHost.layer,
		RemoveDomain.layer,
	]),
);
