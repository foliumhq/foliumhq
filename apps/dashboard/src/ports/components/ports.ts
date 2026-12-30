import { Service } from "@foliumhq/api/project";
import { Port, PortProtocol } from "@foliumhq/api/public-port";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, ChevronDown, Copy, Plus } from "lucide";
import { CopyText } from "#components/copy-text";
import { ClosePort } from "../commands/close-port";
import { OpenPort } from "../commands/open-port";

const protocolNames: Record<PortProtocol, string> = { tcp: "TCP", udp: "UDP" };

const getFailure = (error: {
	readonly _tag: string;
	readonly message?: string;
}) =>
	error._tag === "Unavailable" && error.message !== undefined
		? error.message
		: "Couldn’t reach Folium. Try again.";

const PortsMessage = UiSchema.TaggedEnum({
	ClickedPort: { portId: Schema.String },
	ClickedNew: {},
	UpdatedPort: { port: Schema.String },
	ChangedProtocol: { protocol: PortProtocol },
	SubmittedPortForm: {},
	SucceededOpenPort: { portId: Schema.String },
	FailedRequest: { reason: Schema.String },
	ClickedClose: { portId: Schema.String },
	ClickedCopy: { address: Schema.String },
	CompletedCopy: { copied: Schema.NullOr(Schema.String) },
});

const PortsNoDeps = Html.component({
	name: "Ports",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		selected: Schema.NullOr(Schema.String),
		port: Schema.String,
		protocol: PortProtocol,
		copied: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: PortsMessage,
}).make({
	init: ({
		props: {
			service: { publicPorts, port },
		},
	}) => ({
		selected: publicPorts[0]?.id ?? null,
		port: port === null ? "" : `${port}`,
		protocol: "tcp" as const,
		copied: null,
		error: null,
	}),
	update: {
		ClickedPort: ($, { portId }) => $.evolve({ selected: portId, error: null }),
		ClickedNew: ($) => $.evolve({ selected: null, error: null }),
		UpdatedPort: ($, { port }) => $.evolve({ port, error: null }),
		ChangedProtocol: ($, { protocol }) => $.evolve({ protocol, error: null }),
		SubmittedPortForm: ($) => {
			const port = Number($.model.port);
			return Schema.is(Port)(port)
				? $.evolve({ error: null }).run(
						OpenPort.make({
							serviceId: $.props.service.id,
							protocol: $.model.protocol,
							port,
						}).pipe(
							Command.match({
								onSuccess: ({ portId }) =>
									PortsMessage.SucceededOpenPort({ portId }),
								onFailure: (error) =>
									PortsMessage.FailedRequest({ reason: getFailure(error) }),
							}),
						),
					)
				: $.evolve({ error: "A port is a number from 1 to 65535." });
		},
		SucceededOpenPort: ($, { portId }) =>
			$.evolve({ selected: portId, port: "" }),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
		ClickedClose: ($, { portId }) =>
			$.evolve({ error: null }).run(
				ClosePort.make({ portId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							PortsMessage.FailedRequest({ reason: getFailure(error) }),
					}),
				),
			),
		ClickedCopy: ($, { address }) =>
			$.run(
				CopyText.make({ text: address }).pipe(
					Command.map((isCopied) =>
						PortsMessage.CompletedCopy({ copied: isCopied ? address : null }),
					),
				),
			),
		CompletedCopy: ($, { copied }) => $.evolve({ copied }),
	},
	view: (h, { selected, port, protocol, copied, error }) => {
		const { publicPorts } = h.props.service;
		const open = publicPorts.find(({ id }) => id === selected);
		const alert =
			error !== null &&
			h.p.class("form-error").attr("role", "alert").children(error);

		return h.div.class("drawer-split").children(
			h.div
				.class("drawer-items")
				.attrs({ role: "group", "aria-label": "Ports" })
				.children(
					publicPorts.map((other) =>
						h.button
							.key(other.id)
							.attrs({
								type: "button",
								"aria-current": other.id === selected ? "true" : undefined,
							})
							.on("click", PortsMessage.ClickedPort({ portId: other.id }))
							.children(`${other.port} ${protocolNames[other.protocol]}`),
					),
					h.button
						.attrs({
							type: "button",
							"aria-current": open === undefined ? "true" : undefined,
						})
						.on("click", PortsMessage.ClickedNew())
						.children(Icon(h, { icon: Plus }), "New port"),
				),
			open === undefined
				? h.form
						.key("new")
						.class("drawer-pane")
						.on("submit", PortsMessage.SubmittedPortForm())
						.children(
							h.div.class("port-fields").children(
								h.label.children(
									"Port your app listens on",
									h.input
										.attrs({
											type: "number",
											required: "",
											min: "1",
											max: "65535",
											placeholder: "25565",
										})
										.value(port)
										.on("input", ({ value }) =>
											PortsMessage.UpdatedPort({ port: value }),
										),
								),
								h.div.class("dialog-select").children(
									h.select
										.attr("aria-label", "Protocol")
										.value(protocol)
										.on("change", ({ value }) =>
											PortsMessage.ChangedProtocol({
												protocol: value === "udp" ? "udp" : "tcp",
											}),
										)
										.children(
											PortProtocol.literals.map((option) =>
												h.option
													.key(option)
													.attr("value", option)
													.children(protocolNames[option]),
											),
										),
									Icon(h, { icon: ChevronDown }),
								),
							),
							h.div.class("drawer-pane-actions").children(
								h.button
									.class(buttonVariants({ size: "sm" }))
									.attr("type", "submit")
									.disabled(h.isRunning(OpenPort))
									.children("Open port"),
								alert,
							),
						)
				: h.div
						.key(open.id)
						.class("drawer-pane")
						.children(
							h.div.class("domain").children(
								h.h3(`${open.port} ${protocolNames[open.protocol]}`),
								Button(h, {
									variant: "ghost",
									size: "sm",
									class: "ml-auto",
									disabled: h.isRunning(ClosePort),
									onPress: PortsMessage.ClickedClose({ portId: open.id }),
								}).children("Close port"),
							),
							alert,
							h.p.class("drawer-pane-label").children("Public address"),
							Button(h, {
								variant: "ghost",
								size: "none",
								class: "internal-address",
								onPress: PortsMessage.ClickedCopy({ address: open.address }),
							})
								.attr("aria-label", `Copy ${open.address}`)
								.children(
									open.address,
									Icon(h, { icon: copied === open.address ? Check : Copy }),
								),
						),
		);
	},
});

export const Ports = PortsNoDeps.pipe(
	Component.provide([OpenPort.layer, ClosePort.layer]),
);
