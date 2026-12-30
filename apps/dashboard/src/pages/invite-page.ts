import { Button } from "@foliumhq/ui/components/button";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { OpenUrl } from "#components/open-url";
import { AcceptInvite } from "#organizations/commands/accept-invite";
import { GetReceivedInvite } from "#organizations/queries/get-received-invite";
import { AppRoute } from "#routes";
import { SignIn } from "#session/components/sign-in";

const Navigation = Router.navigable(AppRoute);

const InvitePageMessage = UiSchema.TaggedEnum({
	ClickedJoin: {},
	ClickedTryAgain: {},
	SucceededAcceptInvite: { organizationId: Schema.String },
	FailedAcceptInvite: { isGone: Schema.Boolean },
});

const InvitePageNoDeps = Html.component({
	name: "InvitePage",
	props: Schema.Struct({ token: Schema.String }),
	model: Schema.Struct({
		status: Schema.Literals(["asking", "gone", "failed"]),
	}),
	message: InvitePageMessage,
	queries: {
		invite: {
			query: GetReceivedInvite,
			args: ({ props }) => ({ token: props.token }),
		},
	},
}).make({
	init: () => ({ status: "asking" }),
	update: {
		ClickedJoin: ($) =>
			$.evolve({ status: "asking" }).run(
				AcceptInvite.make({ token: $.props.token }).pipe(
					Command.match({
						onSuccess: ({ organizationId }) =>
							InvitePageMessage.SucceededAcceptInvite({ organizationId }),
						onFailure: ({ _tag }) =>
							InvitePageMessage.FailedAcceptInvite({
								isGone: _tag === "NotFound",
							}),
					}),
				),
			),
		ClickedTryAgain: ($) =>
			$.run(
				OpenUrl.make({
					url: AppRoute.Invite.href({ params: { token: $.props.token } }),
					target: "_self",
				}).pipe(Command.asNoop),
			),
		SucceededAcceptInvite: ($, { organizationId }) =>
			$.run(
				Navigation.Organization.replace({
					params: { id: organizationId },
				}).pipe(Command.asNoop),
			),
		FailedAcceptInvite: ($, { isGone }) =>
			$.evolve({ status: isGone ? "gone" : "failed" }),
	},
	head: () => [
		Head.title("Invite | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h, { status }) => {
		const logo = h.img.attrs({
			src: "/assets/folium.svg",
			alt: "Folium",
			width: "30",
			height: "30",
		});
		const gone = h.main
			.class("sign-in")
			.children(
				logo,
				h.h1("This invite no longer works"),
				h.p("Ask for a new one."),
			);
		if (status === "gone") return gone;

		return AsyncResult.builder(h.queries.invite)
			.onErrorTag("Unauthorized", () =>
				SignIn(h, {
					key: "sign-in",
					props: {
						callbackUrl: AppRoute.Invite.href({
							params: { token: h.props.token },
						}),
					},
				}),
			)
			.onErrorTag("NotFound", () => gone)
			.onFailure(() =>
				h.main.class("sign-in").children(
					logo,
					h.h1("Couldn’t reach Folium"),
					Button(h, {
						class: "w-full",
						onPress: InvitePageMessage.ClickedTryAgain(),
					}).children("Try again"),
				),
			)
			.onSuccess(({ organization, inviter }) =>
				h.main.class("sign-in").children(
					logo,
					h.h1(`Join ${organization}`),
					h.p(`${inviter} invited you.`),
					Button(h, {
						class: "w-full",
						disabled: h.isRunning(AcceptInvite),
						onPress: InvitePageMessage.ClickedJoin(),
					}).children("Join"),
					status === "failed" &&
						h.p
							.attr("role", "alert")
							.children("Couldn’t reach Folium. Try again."),
				),
			)
			.orElse(() => h.main.attr("aria-busy", "true"));
	},
});

export const InvitePage = InvitePageNoDeps.pipe(
	Component.provide(Layer.merge(GetReceivedInvite.layer, AcceptInvite.layer)),
);
