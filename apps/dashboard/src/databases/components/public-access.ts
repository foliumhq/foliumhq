import {
	AllowedIp,
	getPublicUrl,
	PublicAccess as Access,
} from "@foliumhq/api/public-port";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, Copy, Eye, EyeOff, X } from "lucide";
import { ConfirmDialog } from "#components/confirm-dialog";
import { CopyText } from "#components/copy-text";
import { ChangeAllowedIps } from "../commands/change-allowed-ips";
import { CloseDatabase } from "../commands/close-database";
import { FindMyIp } from "../commands/find-my-ip";
import { OpenDatabase } from "../commands/open-database";
import { RenewPublicLogin } from "../commands/renew-public-login";
import { getQueryError } from "../get-query-error";
import { GetPublicPassword } from "../queries/get-public-password";

const PublicAccessMessage = UiSchema.TaggedEnum({
	ClickedSwitch: {},
	ClickedTurnOff: {},
	RequestedClose: {},
	ClickedNewLogin: {},
	ClickedShow: {},
	ClickedCopy: { url: Schema.String },
	CompletedCopy: { isCopied: Schema.Boolean },
	UpdatedIp: { ip: Schema.String },
	SubmittedIp: {},
	ClickedOnlyMine: {},
	CompletedFindMyIp: { ip: Schema.String },
	ClickedRemoveIp: { ip: Schema.String },
	SucceededRequest: {},
	FailedRequest: { reason: Schema.String },
});

const settle = Command.match({
	onSuccess: () => PublicAccessMessage.SucceededRequest(),
	onFailure: (error: { readonly _tag: string; readonly message?: string }) =>
		PublicAccessMessage.FailedRequest({ reason: getQueryError(error) }),
});

const PublicAccessNoDeps = Html.component({
	name: "PublicAccess",
	props: Schema.Struct({
		serviceId: Schema.String,
		access: Schema.NullOr(Access),
	}),
	model: Schema.Struct({
		isTurningOff: Schema.Boolean,
		isShown: Schema.Boolean,
		isCopied: Schema.Boolean,
		ip: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: PublicAccessMessage,
	queries: {
		password: {
			query: GetPublicPassword,
			args: ({ props: { serviceId, access } }) =>
				access === null ? undefined : { serviceId, login: access.login },
		},
	},
}).make({
	init: () => ({
		isTurningOff: false,
		isShown: false,
		isCopied: false,
		ip: "",
		error: null,
	}),
	update: ($, message) => {
		const { serviceId, access } = $.props;
		const allow = (ip: string) =>
			$.evolve({ ip: "", error: null }).run(
				ChangeAllowedIps.make({ serviceId, added: [ip], removed: [] }).pipe(
					settle,
				),
			);

		return PublicAccessMessage.match(message, {
			ClickedSwitch: () =>
				access === null
					? $.evolve({ error: null }).run(
							OpenDatabase.make({ serviceId }).pipe(settle),
						)
					: $.evolve({ isTurningOff: true, error: null }),
			ClickedTurnOff: () =>
				$.evolve({ error: null }).run(
					CloseDatabase.make({ serviceId }).pipe(settle),
				),
			RequestedClose: () => $.evolve({ isTurningOff: false, error: null }),
			ClickedNewLogin: () =>
				$.evolve({ isCopied: false, error: null }).run(
					RenewPublicLogin.make({ serviceId }).pipe(settle),
				),
			ClickedShow: () => $.evolve({ isShown: (isShown) => !isShown }),
			ClickedCopy: ({ url }) =>
				$.run(
					CopyText.make({ text: url }).pipe(
						Command.map((isCopied) =>
							PublicAccessMessage.CompletedCopy({ isCopied }),
						),
					),
				),
			CompletedCopy: ({ isCopied }) => $.evolve({ isCopied }),
			UpdatedIp: ({ ip }) => $.evolve({ ip, error: null }),
			SubmittedIp: () => {
				const ip = $.model.ip.trim();
				return Schema.is(AllowedIp)(ip)
					? allow(ip)
					: $.evolve({
							error:
								"Use an IP like 203.0.113.7, or a range like 198.51.100.0/24.",
						});
			},
			ClickedOnlyMine: () =>
				$.evolve({ error: null }).run(
					FindMyIp.make({}).pipe(
						Command.map((ip) => PublicAccessMessage.CompletedFindMyIp({ ip })),
					),
				),
			CompletedFindMyIp: ({ ip }) =>
				Schema.is(AllowedIp)(ip)
					? allow(ip)
					: $.evolve({ error: "Couldn’t find your IP. Type it instead." }),
			ClickedRemoveIp: ({ ip }) =>
				$.evolve({ error: null }).run(
					ChangeAllowedIps.make({ serviceId, added: [], removed: [ip] }).pipe(
						settle,
					),
				),
			SucceededRequest: () => $.evolve({ isTurningOff: false }),
			FailedRequest: ({ reason }) => $.evolve({ error: reason }),
		});
	},
	view: (h, { isTurningOff, isShown, isCopied, ip, error }) => {
		const { access } = h.props;
		const password = AsyncResult.isSuccess(h.queries.password)
			? h.queries.password.value
			: null;
		const isOpening = h.isRunning(OpenDatabase);
		const alert =
			error !== null &&
			!isTurningOff &&
			h.p.class("form-error").attr("role", "alert").children(error);

		return h.dl.class("connect public-access").children(
			h.dt("Public access"),
			h.dd(
				h.button
					.class("switch")
					.attrs({
						type: "button",
						role: "switch",
						"aria-label": "Public access",
						"aria-checked": `${access !== null || isOpening}`,
					})
					.disabled(isOpening)
					.on("click", PublicAccessMessage.ClickedSwitch())
					.children(h.i()),
				access === null && alert,
			),
			access !== null && [
				h.dt("Connection URL"),
				h.dd.children(
					h.div.class("secret-url").children(
						h.code(
							getPublicUrl(
								access,
								isShown && password !== null ? password : "••••••••",
							),
						),
						Button(h, {
							variant: "ghost",
							size: "icon",
							disabled: password === null,
							onPress: PublicAccessMessage.ClickedShow(),
						})
							.attr("aria-label", isShown ? "Hide password" : "Show password")
							.children(Icon(h, { icon: isShown ? EyeOff : Eye })),
						Button(h, {
							variant: "ghost",
							size: "icon",
							disabled: password === null,
							onPress: PublicAccessMessage.ClickedCopy({
								url: getPublicUrl(access, password ?? ""),
							}),
						})
							.attr("aria-label", "Copy connection URL")
							.children(Icon(h, { icon: isCopied ? Check : Copy })),
					),
					Button(h, {
						variant: "outline",
						size: "sm",
						disabled: h.isRunning(RenewPublicLogin),
						onPress: PublicAccessMessage.ClickedNewLogin(),
					}).children("New login"),
				),
				h.dt("Allowed IPs"),
				h.dd.children(
					h.form
						.class("allowed-ips")
						.on("submit", PublicAccessMessage.SubmittedIp())
						.children(
							access.allowedIps.map((allowed) =>
								h.span
									.key(allowed)
									.class("allowed-ip")
									.children(
										h.code(allowed),
										h.button
											.attrs({
												type: "button",
												"aria-label": `Remove ${allowed}`,
											})
											.on(
												"click",
												PublicAccessMessage.ClickedRemoveIp({ ip: allowed }),
											)
											.children(Icon(h, { icon: X })),
									),
							),
							h.input
								.attrs({
									"aria-label": "Add an IP",
									placeholder:
										access.allowedIps.length === 0 ? "Any IP" : "Add an IP",
									autocomplete: "off",
									spellcheck: "false",
								})
								.value(ip)
								.on("input", ({ value }) =>
									PublicAccessMessage.UpdatedIp({ ip: value }),
								),
							h.button
								.class("text-link")
								.attr("type", "button")
								.disabled(h.isRunning(FindMyIp))
								.on("click", PublicAccessMessage.ClickedOnlyMine())
								.children(
									access.allowedIps.length === 0 ? "Only mine" : "Add mine",
								),
						),
					alert,
				),
			],
			isTurningOff &&
				access !== null &&
				ConfirmDialog(h, {
					key: "turn-off",
					title: "Turn off public access?",
					action: "Turn off",
					error,
					isRunning: h.isRunning(CloseDatabase),
					onConfirm: PublicAccessMessage.ClickedTurnOff(),
					onRequestClose: PublicAccessMessage.RequestedClose(),
					children: [
						h.p
							.class("dialog-text")
							.children(
								"Open connections close right away. Your apps stay connected.",
							),
					],
				}),
		);
	},
});

export const PublicAccess = PublicAccessNoDeps.pipe(
	Component.provide([
		GetPublicPassword.layer,
		OpenDatabase.layer,
		CloseDatabase.layer,
		RenewPublicLogin.layer,
		ChangeAllowedIps.layer,
	]),
);
