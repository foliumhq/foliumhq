import { Button } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

export type ConfirmDialogProps<M, C> = {
	key: string;
	title: string;
	action: string;
	variant?: "default" | "destructive";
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
		variant = "destructive",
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
			...children,
			error !== null &&
				h.p.class("form-error").attr("role", "alert").children(error),
			h.div.class("dialog-actions").children(
				Button(h, {
					variant: "outline",
					size: "sm",
					onPress: onRequestClose,
				}).children("Cancel"),
				Button(h, {
					variant,
					size: "sm",
					disabled: isRunning,
					onPress: onConfirm,
				}).children(action),
			),
		],
	});
}
