import { type DatabaseHost, databaseHostNames } from "@foliumhq/api/hosting";
import type { HostOffer, Service } from "@foliumhq/api/project";
import { Icon } from "@foliumhq/ui/components/icon";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";
import { Check, Server } from "lucide";
import { HostLogo } from "../host-logo";

export type PlaceMenuProps<M> = {
	service: Service;
	node: FlowNode;
	isAbove: boolean;
	servers: string;
	offers: ReadonlyArray<HostOffer>;
	onPressCurrent: M;
	onPressHost: (host: DatabaseHost) => M;
};

export function PlaceMenu<M>(
	h: Html.H<M>,
	{
		service: { name },
		node,
		isAbove,
		servers,
		offers,
		onPressCurrent,
		onPressHost,
	}: PlaceMenuProps<M>,
) {
	return h.div
		.key("place-menu")
		.class("card-menu nopan nowheel", isAbove && "above")
		.style({
			"--x": `${node.x}px`,
			"--y": `${isAbove ? node.y - 8 : node.y + node.height + 8}px`,
		})
		.attrs({ role: "group", "aria-label": `Where ${name} runs` })
		.children(
			h.button
				.class("menu-row")
				.attrs({ type: "button", "aria-pressed": "true" })
				.on("click", onPressCurrent)
				.children(
					Icon(h, { icon: Server }),
					servers,
					h.span.class("menu-detail").children("Your server"),
					Icon(h, { icon: Check }),
				),
			offers.map(({ host, pricePerMonth }) =>
				h.button
					.key(host)
					.class("menu-row")
					.attr("type", "button")
					.on("click", onPressHost(host))
					.children(
						HostLogo(h, { host }),
						databaseHostNames[host],
						h.span.class("menu-detail").children(`From $${pricePerMonth}/mo`),
					),
			),
		);
}
