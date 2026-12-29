import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import type { Html } from "effect/ui/html";
import { Server } from "lucide";

export type ServersButtonProps<M> = {
	serverCount: number;
	onPress: M;
};

export function ServersButton<M>(
	h: Html.H<M>,
	{ serverCount, onPress }: ServersButtonProps<M>,
) {
	return Button(h, {
		variant: "ghost",
		size: "none",
		class: "gap-2 text-[13px]",
		onPress,
	}).children(
		Icon(h, { icon: Server }),
		serverCount === 0
			? "Add a server"
			: `${serverCount} ${serverCount === 1 ? "server" : "servers"}`,
	);
}
