import { buttonVariants } from "@foliumhq/ui/components/button";
import { Layer, Redacted, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { GetSession, Secret, SignIn, SignOut } from "./auth";
import { WatchEnvironment } from "./deployments/queries/watch-environment";
import { Projects } from "./projects";
import { DashboardRoute, Navigation } from "./routes";

const Message = UiSchema.TaggedEnum({
	ChangedRoute: { route: DashboardRoute },
	SignedOut: {},
	TypedEmail: { email: Schema.String },
	TypedPassword: { password: Secret },
	TypedInvite: { invite: Secret },
	ToggledRegistration: {},
	Submitted: {},
	ClickedSignOut: {},
	Completed: {},
	Failed: { error: Schema.String },
});

function initial() {
	return {
		email: "",
		password: Redacted.make(""),
		invite: Redacted.make(""),
		registering: false,
		error: "",
	};
}

const Page = Html.component({
	name: "Dashboard",
	props: Schema.Struct({ route: DashboardRoute }),
	model: Schema.Struct({
		route: DashboardRoute,
		email: Schema.String,
		password: Secret,
		invite: Secret,
		registering: Schema.Boolean,
		error: Schema.String,
	}),
	restore: false,
	message: Message,
	queries: {
		session: { query: GetSession, args: () => ({}) },
		environment: {
			query: WatchEnvironment,
			args: ({ queries, model }) =>
				AsyncResult.isSuccess(queries.session) && queries.session.value
					? {
							session: queries.session.value.id,
							projectId:
								model.route._tag === "Project" ? model.route.params.id : null,
						}
					: undefined,
			dropPrevious: true,
		},
	},
}).make({
	init: ($) => ({ ...initial(), route: $.props.route }),
	subscriptions: ({ model }) => [
		Router.subscription(DashboardRoute, model.route, (route) =>
			Message.ChangedRoute({ route }),
		),
	],
	update: {
		ChangedRoute: ($, { route }) => $.evolve({ route }),
		SignedOut: ($) =>
			$.evolve(initial()).run(
				Navigation.Projects.replace().pipe(Command.asNoop),
			),
		TypedEmail: ($, { email }) => $.evolve({ email }),
		TypedPassword: ($, { password }) => $.evolve({ password }),
		TypedInvite: ($, { invite }) => $.evolve({ invite }),
		ToggledRegistration: ($) =>
			$.evolve({
				registering: !$.model.registering,
				invite: Redacted.make(""),
				password: Redacted.make(""),
				error: "",
			}),
		Submitted: ($) =>
			$.run(
				SignIn.make({
					email: $.model.email.trim(),
					password: $.model.password,
					invite: $.model.registering ? $.model.invite : null,
				}).pipe(
					Command.match({
						onSuccess: () => Message.Completed(),
						onFailure: (error) => Message.Failed({ error }),
					}),
				),
			),
		ClickedSignOut: ($) =>
			$.run(
				SignOut.make({}).pipe(
					Command.match({
						onSuccess: () => Message.SignedOut(),
						onFailure: (error) => Message.Failed({ error }),
					}),
				),
			),
		Completed: ($) => $.evolve(initial()),
		Failed: ($, { error }) => $.evolve({ error }),
	},
	view: (h, { route, email, password, invite, registering, error }) => {
		const { session, environment } = h.queries;
		if (AsyncResult.isInitial(session)) return h.main;
		if (AsyncResult.isSuccess(session) && session.value) {
			if (AsyncResult.isSuccess(environment))
				return Projects(h, {
					key: session.value.id + DashboardRoute.printPath(route),
					props: {
						snapshot: environment.value,
						email: session.value.email,
						route,
						waiting: environment.waiting,
						error,
					},
					onEmit: { SignedOut: () => Message.ClickedSignOut() },
				});
			if (AsyncResult.isInitial(environment))
				return h.main
					.class("grid min-h-dvh place-items-center")
					.children("Connecting…");
		}
		const saving = h.isRunning(SignIn);
		const title = registering ? "Create account" : "Sign in";
		return h.main.class("grid min-h-dvh place-items-center p-5").children(
			h.form
				.class("grid w-full max-w-xs gap-4")
				.on("submit", Message.Submitted())
				.children(
					h.h1
						.class(
							"mb-1 flex items-center gap-3 text-2xl font-medium tracking-tight",
						)
						.children(
							h.img.attrs({
								src: "/assets/folium.svg",
								alt: "",
								width: "26",
								height: "26",
							}),
							registering ? title : "Sign in to Folium",
						),
					h.label(
						"Email",
						h.input
							.attrs({ type: "email", required: "", autocomplete: "username" })
							.value(email)
							.on("input", ({ value }) => Message.TypedEmail({ email: value })),
					),
					h.label(
						"Password",
						h.input
							.attrs({
								type: "password",
								required: "",
								minlength: "8",
								autocomplete: registering ? "new-password" : "current-password",
							})
							.value(Redacted.value(password))
							.on("input", ({ value }) =>
								Message.TypedPassword({ password: Redacted.make(value) }),
							),
					),
					registering &&
						h.label(
							"Invite code",
							h.input
								.attrs({ type: "password", required: "", autocomplete: "off" })
								.value(Redacted.value(invite))
								.on("input", ({ value }) =>
									Message.TypedInvite({ invite: Redacted.make(value) }),
								),
						),
					error && h.p.attr("role", "alert").children(error),
					AsyncResult.isFailure(session) &&
						h.p.attr("role", "alert").children("Couldn’t connect to Folium."),
					h.button
						.class(buttonVariants({ class: "w-full" }))
						.attr("type", "submit")
						.disabled(saving)
						.children(saving ? "Connecting…" : title),
					h.button
						.class("cursor-pointer text-muted-foreground hover:text-foreground")
						.attr("type", "button")
						.on("click", Message.ToggledRegistration())
						.children(registering ? "Sign in" : "Create account"),
				),
		);
	},
});

export const Dashboard = Page.pipe(
	Component.provide(
		Layer.mergeAll(
			GetSession.layer,
			SignIn.layer,
			SignOut.layer,
			WatchEnvironment.layer,
		),
	),
);
