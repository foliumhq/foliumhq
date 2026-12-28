import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Redacted, Schema } from "effect";
import type { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";

export const Form = Schema.Literals(["Create", "Rename", "Connect", "Rotate"]);
const titles = {
	Create: "New project",
	Rename: "Rename project",
	Connect: "Connect server",
	Rotate: "Rotate token",
};
const actions = {
	Create: "Create project",
	Rename: "Save",
	Connect: "Connect server",
	Rotate: "Rotate token",
};

export type ProjectEditorProps<M> = {
	form: typeof Form.Type | null;
	name: string;
	error: string;
	token: Redacted.Redacted<string> | null;
	saving: boolean;
	disabled: boolean;
	onName: (name: string) => M;
	onClose: M;
	onSubmit: M;
};
export function ProjectEditor<M>(
	h: Html.H<M>,
	{
		form,
		name,
		error,
		token,
		saving,
		disabled,
		onName,
		onClose,
		onSubmit,
	}: ProjectEditorProps<M>,
) {
	return Dialog(h, {
		props: { open: true, modal: true },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => (saving ? undefined : onClose),
			Settled: () => undefined,
		},
		view: (dialog) =>
			h.div(
				dialog.portal(h.div)?.children(
					dialog
						.viewport(
							h.div.class(
								"fixed inset-0 z-20 grid place-items-center overflow-auto bg-black/45 p-4",
							),
						)
						.children(
							dialog
								.popup(
									h.div.class(
										"w-full min-w-0 max-w-sm rounded-xl border bg-panel p-5 text-foreground shadow-xl",
									),
								)
								.children(
									dialog
										.title(
											h.h2.class("mb-4 text-lg font-medium tracking-tight"),
										)
										.children(form ? titles[form] : "Server token"),
									token &&
										h.div.class("grid gap-4").children(
											h.p("Save this token now. It’s only shown once."),
											h.code
												.class(
													"block select-all break-all rounded-md border bg-background p-3 text-xs",
												)
												.children(Redacted.value(token)),
											h.p
												.class("text-secondary-foreground")
												.children(
													"Set ",
													h.code("FOLIUM_DAEMON_TOKEN"),
													" on your server and start ",
													h.code("foliumd"),
													".",
												),
											Button(h, {
												size: "sm",
												class: "ml-auto",
												onPress: onClose,
											}).children("Done"),
										),
									form &&
										h.form
											.class("grid gap-4")
											.on("submit", onSubmit)
											.children(
												form === "Rotate" &&
													h.p
														.class("break-words")
														.children(
															"Disconnect ",
															name,
															" and revoke its current token?",
														),
												form !== "Rotate" &&
													h.label(
														form === "Connect" ? "Server name" : "Project name",
														dialog
															.initialFocus(h.input)
															.attrs({
																required: "",
																maxlength: "64",
																autocomplete: "off",
															})
															.value(name)
															.on("input", ({ value }) => onName(value)),
													),
												error && h.p.attr("role", "alert").children(error),
												h.div.class("flex justify-end gap-2").children(
													Button(h, {
														variant: "ghost",
														size: "sm",
														disabled: saving,
														onPress: onClose,
													}).children("Cancel"),
													h.button
														.class(buttonVariants({ size: "sm" }))
														.attr("type", "submit")
														.disabled(disabled)
														.children(saving ? "Saving…" : actions[form]),
												),
											),
								),
						),
				),
			),
	});
}
