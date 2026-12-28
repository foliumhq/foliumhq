import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import type { Html } from "effect/ui/html";
import { ArrowUpRight, Play } from "lucide";
import { dashboardUrl } from "#dashboard";

export type HeroProps<M> = {
	isInert: boolean;
	onWatch: M;
};

export function Hero<M>(h: Html.H<M>, { isInert, onWatch }: HeroProps<M>) {
	return h.div
		.class("hero")
		.attr("inert", isInert ? "" : undefined)
		.children(
			h.div.class("scenery").children(
				h.img.attrs({
					src: "/assets/coast.webp",
					alt: "",
					width: "2022",
					height: "778",
					fetchpriority: "high",
				}),
				h.i,
			),
			h.div.class("wrap").children(
				h.h1("Deploy apps to", h.br, "your own servers."),
				h.div.class("actions").children(
					ButtonLink(h, {
						href: dashboardUrl,
						class: "hero-launch",
					}).children("Open workspace", Icon(h, { icon: ArrowUpRight })),
					ButtonLink(h, {
						href: "/#demo",
						variant: "link",
						size: "none",
						class: "hero-watch",
					})
						.on("click", onWatch, { preventDefault: true })
						.children(
							Icon(h, { icon: Play, class: "w-3.5 fill-current" }),
							"Watch a deploy",
						),
				),
			),
		);
}
