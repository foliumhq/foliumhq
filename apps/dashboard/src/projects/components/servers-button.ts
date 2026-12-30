import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import type { Html } from "effect/ui/html";
import { Server } from "lucide";

export type ServersButtonProps<M> = {
	serverCount: number;
	isNeeded?: boolean;
	onPress: M;
};

export function ServersButton<M>(
	h: Html.H<M>,
	{ serverCount, isNeeded = false, onPress }: ServersButtonProps<M>,
) {
	return Button(h, {
		variant: "ghost",
		size: "none",
		class: "gap-2 text-[13px]",
		onPress,
	}).children(
		isNeeded ? StatusDot(h, { status: "pending" }) : Icon(h, { icon: Server }),
		serverCount === 0
			? "Add a server"
			: `${serverCount} ${serverCount === 1 ? "server" : "servers"}`,
	);
}
