import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { SignIn } from "#session/components/sign-in";

export const SignInPage = Html.component({
	name: "SignInPage",
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	head: () => [
		Head.title("Sign in | Folium"),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h) => SignIn(h, { key: "sign-in", props: { callbackUrl: "/app" } }),
});
