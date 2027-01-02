import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Dialog as DialogPrimitive } from "effect/ui/kit";
import { ArrowLeft, X } from "lucide";
import { cn } from "../lib/cn";
import { Button, buttonVariants } from "./button";
import { Icon } from "./icon";

export type DialogProps<M, C> = {
	key: string;
	title: string;
	isOpen: boolean;
	onRequestClose: M;
	onBack?: M | undefined;
	children: C;
};

export function Dialog<M, C extends View.Children<M>>(
	h: Html.H<M>,
	{ key, title, isOpen, onRequestClose, onBack, children }: DialogProps<M, C>,
) {
	return DialogPrimitive(h, {
		key,
		props: { open: isOpen },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => onRequestClose,
			Settled: () => undefined,
		},
		view: (dialog) =>
			h.div.class("contents").children(
				dialog.portal(h.div)?.children(
					dialog.backdrop(
						h.div.class(
							"bg-background/60 fixed inset-0 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0",
						),
					),
					dialog
						.viewport(
							h.div.class(
								"fixed inset-0 flex items-center justify-center overflow-auto p-4",
							),
						)
						.children(
							dialog
								.popup(
									h.div.class(
										"border-input bg-card text-card-foreground w-full max-w-[560px] min-w-0 rounded-xl border px-6 pb-6 text-sm shadow-[0_24px_60px_#0008] transition duration-200 ease-(--ease-spring) data-ending-style:opacity-0 data-starting-style:translate-y-2 data-starting-style:opacity-0",
									),
								)
								.children(
									h.div
										.class("-mr-2.5 flex min-h-[60px] items-center py-3")
										.children(
											onBack !== undefined &&
												Button(h, {
													variant: "ghost",
													size: "icon",
													class: "mr-1 -ml-2.5 shrink-0",
													onPress: onBack,
												})
													.attr("aria-label", "Back")
													.children(Icon(h, { icon: ArrowLeft })),
											dialog
												.title(
													h.h2.class(
														"text-[17px] font-[560] tracking-[-0.024em]",
													),
												)
												.children(title),
											dialog
												.close(
													h.button.class(
														cn(
															buttonVariants({
																variant: "ghost",
																size: "icon",
															}),
															"ml-auto shrink-0",
														),
													),
												)
												.attr("aria-label", "Close")
												.children(Icon(h, { icon: X })),
										),
									children,
								),
						),
				),
			),
	});
}
