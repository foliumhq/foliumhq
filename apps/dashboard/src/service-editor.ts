import type {
	Environment,
	WorkspaceSnapshot,
} from "@foliumhq/protocol/deployment";
import { buttonVariants } from "@foliumhq/ui/components/button";
import { Schema } from "effect";
import type { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";

export const Editor = Schema.Struct({
	removing: Schema.Boolean,
	target: Schema.NullOr(
		Schema.Struct({ id: Schema.String, version: Schema.String }),
	),
	name: Schema.String,
	image: Schema.String,
	port: Schema.String,
	serverId: Schema.NullOr(Schema.String),
});

export type ServiceEditorProps<M> = {
	editor: typeof Editor.Type;
	suggestedName: string;
	servers: WorkspaceSnapshot["servers"];
	onServer: (id: string) => M;
	disabled: boolean;
	error: string;
	onName: (name: string) => M;
	onImage: (image: string) => M;
	onPort: (port: string) => M;
	onClose: M;
	canRemove: boolean;
	onRemove: M;
	onSubmit: M;
};

export function ServiceEditor<M>(
	h: Html.H<M>,
	{
		editor,
		suggestedName,
		servers,
		onServer,
		disabled,
		error,
		onName,
		onImage,
		onPort,
		onClose,
		canRemove,
		onRemove,
		onSubmit,
	}: ServiceEditorProps<M>,
) {
	return Dialog(h, {
		props: { open: true, modal: true },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => onClose,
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
										"w-full max-w-sm rounded-xl border bg-panel p-5 text-foreground shadow-xl",
									),
								)
								.children(
									dialog
										.title(
											h.h2.class("mb-4 text-lg font-medium tracking-tight"),
										)
										.children(editor.target ? editor.name : "Add service"),
									h.form
										.class("grid gap-4")
										.on("submit", onSubmit)
										.children(
											editor.removing
												? h.p("Remove this service and stop its container?")
												: [
														h.label(
															"Docker image",
															dialog
																.initialFocus(h.input)
																.attrs({
																	required: "",
																	placeholder: "nginx:alpine",
																	autocapitalize: "none",
																	spellcheck: "false",
																})
																.value(editor.image)
																.on("input", ({ value }) => onImage(value)),
														),
														h.div.class("flex gap-3").children(
															!editor.target &&
																h.label.class("min-w-0 flex-1").children(
																	"Name",
																	h.input
																		.attrs({
																			placeholder: suggestedName,
																			autocapitalize: "none",
																			spellcheck: "false",
																		})
																		.value(editor.name)
																		.on("input", ({ value }) => onName(value)),
																),
															h.label.class("w-24").children(
																"Port",
																h.input
																	.attrs({
																		type: "number",
																		required: "",
																		min: "1",
																		max: "65535",
																	})
																	.value(editor.port)
																	.on("input", ({ value }) => onPort(value)),
															),
														),
														servers.length > 0 &&
															h.label(
																"Server",
																h.select
																	.attr("required", "")
																	.value(editor.serverId ?? "")
																	.on("change", ({ value }) => onServer(value))
																	.children(
																		!editor.serverId &&
																			h.option
																				.attr("value", "")
																				.children("Choose server"),
																		servers.map((server) =>
																			h.option
																				.key(server.id)
																				.attr("value", server.id)
																				.children(server.name),
																		),
																	),
															),
													],
											error && h.p.attr("role", "alert").children(error),
											h.div
												.class("mt-1 flex flex-wrap justify-end gap-2")
												.children(
													canRemove &&
														!editor.removing &&
														h.button
															.attr("type", "button")
															.class(
																"mr-auto cursor-pointer text-xs text-destructive",
															)
															.disabled(disabled)
															.on("click", onRemove)
															.children("Remove service"),

													dialog
														.close(
															h.button
																.class(
																	buttonVariants({
																		variant: "ghost",
																		size: "sm",
																	}),
																)
																.attr("type", "button"),
														)
														.children("Cancel"),
													h.button
														.class(buttonVariants({ size: "sm" }))
														.attr("type", "submit")
														.disabled(disabled)
														.children(
															editor.removing
																? "Confirm removal"
																: "Stage changes",
														),
												),
										),
								),
						),
				),
			),
	});
}

export function serviceName(image: string, services: Environment) {
	const repo = image.trim().split("/").at(-1)?.split(/[:@]/u)[0];
	const base = repo?.toLowerCase().replaceAll(".", "-").slice(0, 63) || "app";
	const names = new Set(services.map((service) => service.name));
	let name = base;
	for (let i = 2; names.has(name); i++) {
		const suffix = `-${i}`;
		name = base.slice(0, 63 - suffix.length) + suffix;
	}
	return name;
}
