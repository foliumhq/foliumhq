import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, Input } from "effect/ui/kit";
import { OpenUrl } from "#components/open-url";
import { SignInWithGitHub, SignInWithPassword } from "../commands/sign-in";

const SignInMessage = UiSchema.TaggedEnum({
	ClickedGitHub: {},
	SucceededSignInWithGitHub: { url: Schema.String },
	UpdatedEmail: { email: Schema.String },
	UpdatedPassword: { password: Schema.String },
	SubmittedPasswordForm: {},
	SucceededSignInWithPassword: {},
	FailedSignIn: {},
});

const SignInNoDeps = Html.component({
	name: "SignIn",
	model: Schema.Struct({
		email: Schema.String,
		password: Schema.String,
		hasFailed: Schema.Boolean,
	}),
	message: SignInMessage,
}).make({
	init: () => ({ email: "", password: "", hasFailed: false }),
	update: {
		ClickedGitHub: ($) =>
			$.evolve({ hasFailed: false }).run(
				SignInWithGitHub.make({ callbackUrl: "/app" }).pipe(
					Command.match({
						onSuccess: ({ url }) =>
							SignInMessage.SucceededSignInWithGitHub({ url }),
						onFailure: () => SignInMessage.FailedSignIn(),
					}),
				),
			),
		SucceededSignInWithGitHub: ($, { url }) =>
			$.run(OpenUrl.make({ url, target: "_self" }).pipe(Command.asNoop)),
		UpdatedEmail: ($, { email }) => $.evolve({ email }),
		UpdatedPassword: ($, { password }) => $.evolve({ password }),
		SubmittedPasswordForm: ($) =>
			$.evolve({ hasFailed: false }).run(
				SignInWithPassword.make({
					email: $.model.email,
					password: $.model.password,
				}).pipe(
					Command.match({
						onSuccess: () => SignInMessage.SucceededSignInWithPassword(),
						onFailure: () => SignInMessage.FailedSignIn(),
					}),
				),
			),
		SucceededSignInWithPassword: ($) =>
			$.run(
				OpenUrl.make({ url: "/app", target: "_self" }).pipe(Command.asNoop),
			),
		FailedSignIn: ($) => $.evolve({ hasFailed: true }),
	},
	view: (h, { email, password, hasFailed }) =>
		h.main.class("sign-in").children(
			h.img.attrs({
				src: "/assets/folium.svg",
				alt: "Folium",
				width: "30",
				height: "30",
			}),
			h.h1("Sign in to Folium"),
			Button(h, {
				class: "w-full",
				disabled: h.isRunning(SignInWithGitHub),
				onPress: SignInMessage.ClickedGitHub(),
			}).children("Continue with GitHub"),
			import.meta.env.DEV &&
				Form(h, {
					key: "password",
					onEmit: { Submitted: () => SignInMessage.SubmittedPasswordForm() },
					view: (form) =>
						form.root(h.form).children(
							Input(h, {
								element: h.input.attrs({
									type: "email",
									"aria-label": "Email",
									placeholder: "Email",
									autocomplete: "email",
									required: "",
								}),
								props: { value: email },
								onUpdate: ({ value }) =>
									SignInMessage.UpdatedEmail({ email: value }),
							}),
							Input(h, {
								element: h.input.attrs({
									type: "password",
									"aria-label": "Password",
									placeholder: "Password",
									autocomplete: "current-password",
									minlength: "8",
									required: "",
								}),
								props: { value: password },
								onUpdate: ({ value }) =>
									SignInMessage.UpdatedPassword({ password: value }),
							}),
							h.button
								.class(buttonVariants({ variant: "outline", class: "w-full" }))
								.attr("type", "submit")
								.disabled(h.isRunning(SignInWithPassword))
								.children("Continue with email"),
						),
				}),
			hasFailed &&
				h.p.attr("role", "alert").children("Couldn’t sign you in. Try again."),
		),
});

export const SignIn = SignInNoDeps.pipe(
	Component.provide(
		Layer.mergeAll(SignInWithPassword.layer, SignInWithGitHub.layer).pipe(
			Layer.provide(FetchHttpClient.layer),
		),
	),
);
