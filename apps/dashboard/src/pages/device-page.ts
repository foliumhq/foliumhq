import { buttonVariants } from "@foliumhq/ui/components/button";
import { cn } from "@foliumhq/ui/lib/cn";
import { Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Input } from "effect/ui/kit";
import { AppRoute } from "#routes";
import { ApproveDevice } from "#session/commands/approve-device";
import { SignIn } from "#session/components/sign-in";
import { WatchSession } from "#session/queries/watch-session";

const DevicePageMessage = UiSchema.TaggedEnum({
	UpdatedCode: { code: Schema.String },
	SubmittedCode: {},
	SucceededApprove: {},
	FailedApprove: {},
});

const DevicePageNoDeps = Html.component({
	name: "DevicePage",
	model: Schema.Struct({
		code: Schema.String,
		status: Schema.Literals(["asking", "approved", "failed"]),
	}),
	message: DevicePageMessage,
	queries: { session: { query: WatchSession, args: () => ({}) } },
}).make({
	init: () => ({ code: "", status: "asking" }),
	update: {
		UpdatedCode: ($, { code }) => $.evolve({ code, status: "asking" }),
		SubmittedCode: ($) =>
			$.evolve({ status: "asking" }).run(
				ApproveDevice.make({ userCode: $.model.code }).pipe(
					Command.match({
						onSuccess: () => DevicePageMessage.SucceededApprove(),
						onFailure: () => DevicePageMessage.FailedApprove(),
					}),
				),
			),
		SucceededApprove: ($) => $.evolve({ status: "approved" }),
		FailedApprove: ($) => $.evolve({ status: "failed" }),
	},
	head: () => [
		Head.title("Connect the CLI | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h, { code, status }) =>
		AsyncResult.builder(h.queries.session)
			.onErrorTag("Unauthorized", () =>
				SignIn(h, {
					key: "sign-in",
					props: { callbackUrl: AppRoute.Device.href() },
				}),
			)
			.onSuccess(({ user }) =>
				h.main.class("sign-in").children(
					h.img.attrs({
						src: "/assets/folium.svg",
						alt: "Folium",
						width: "30",
						height: "30",
					}),
					h.h1(status === "approved" ? "CLI connected" : "Connect the CLI"),
					status === "approved"
						? h.p.attr("role", "status").children("Go back to your terminal.")
						: [
								h.p(
									`It will be able to do anything ${user.email} can. Type the code your terminal shows:`,
								),
								h.form
									.key("code")
									.class("device-form")
									.on("submit", DevicePageMessage.SubmittedCode())
									.children(
										Input(h, {
											element: h.input.attrs({
												class: "device-code",
												"aria-label": "Code",
												autocomplete: "off",
												autocapitalize: "characters",
												spellcheck: "false",
												required: "",
											}),
											props: { value: code },
											onUpdate: ({ value }) =>
												DevicePageMessage.UpdatedCode({ code: value }),
										}),
										h.button
											.class(cn(buttonVariants(), "w-full"))
											.attr("type", "submit")
											.disabled(h.isRunning(ApproveDevice))
											.children("Approve"),
									),
							],
					status === "failed" &&
						h.p
							.attr("role", "alert")
							.children(
								"That code doesn’t work. Check it, or run folium login again.",
							),
				),
			)
			.orElse(() => h.main.attr("aria-busy", "true")),
});

export const DevicePage = DevicePageNoDeps.pipe(
	Component.provide(
		Layer.merge(
			WatchSession.layer,
			ApproveDevice.layer.pipe(Layer.provide(FetchHttpClient.layer)),
		),
	),
);
