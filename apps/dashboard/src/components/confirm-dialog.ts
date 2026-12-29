import { Button } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

export type ConfirmDialogProps<M, C> = {
	key: string;
	title: string;
	action: string;
	error: string | null;
	isRunning: boolean;
	onConfirm: M;
	onRequestClose: M;
	children: C;
};

export function ConfirmDialog<M, C extends View.Children<M>>(
	h: Html.H<M>,
	{
		key,
		title,
		action,
		error,
		isRunning,
		onConfirm,
		onRequestClose,
		children,
	}: ConfirmDialogProps<M, C>,
) {
	return Dialog(h, {
		key,
		title,
		isOpen: true,
		onRequestClose,
		children: [
			h.div.class("dialog-confirm").children(
				...children,
				error !== null &&
					h.p.class("dialog-error").attr("role", "alert").children(error),
				Button(h, {
					size: "sm",
					disabled: isRunning,
					onPress: onConfirm,
				}).children(action),
			),
		],
	});
}
