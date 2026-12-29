import { Button } from "@foliumhq/ui/components/button";
import { Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { AppRoute } from "#routes";
import { ApproveDevice } from "#session/commands/approve-device";
import { SignIn } from "#session/components/sign-in";
import { WatchSession } from "#session/queries/watch-session";

const DevicePageMessage = UiSchema.TaggedEnum({
	ClickedApprove: {},
	SucceededApprove: {},
	FailedApprove: {},
});

const DevicePageNoDeps = Html.component({
	name: "DevicePage",
	props: Schema.Struct({ userCode: Schema.String }),
	model: Schema.Struct({
		status: Schema.Literals(["asking", "approved", "failed"]),
	}),
	message: DevicePageMessage,
	queries: { session: { query: WatchSession, args: () => ({}) } },
}).make({
	init: () => ({ status: "asking" }),
	update: {
		ClickedApprove: ($) =>
			$.evolve({ status: "asking" }).run(
				ApproveDevice.make({ userCode: $.props.userCode }).pipe(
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
	view: (h, { status }) => {
		const { userCode } = h.props;
		return AsyncResult.builder(h.queries.session)
			.onErrorTag("Unauthorized", () =>
				SignIn(h, {
					key: "sign-in",
					props: {
						callbackUrl: AppRoute.Device.href({
							search: { user_code: userCode },
						}),
					},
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
									`It will be able to do anything ${user.email} can. Approve only if your terminal shows this code:`,
								),
								h.code.class("device-code").children(userCode),
								Button(h, {
									class: "w-full",
									disabled: h.isRunning(ApproveDevice),
									onPress: DevicePageMessage.ClickedApprove(),
								}).children("Approve"),
							],
					status === "failed" &&
						h.p
							.attr("role", "alert")
							.children(
								"That code doesn’t work anymore. Run folium login again.",
							),
				),
			)
			.orElse(() => h.main.attr("aria-busy", "true"));
	},
});

export const DevicePage = DevicePageNoDeps.pipe(
	Component.provide(
		Layer.merge(
			WatchSession.layer,
			ApproveDevice.layer.pipe(Layer.provide(FetchHttpClient.layer)),
		),
	),
);
