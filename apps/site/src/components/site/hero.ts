import { ButtonLink } from "@foliumhq/ui/components/button-link";
import { Icon } from "@foliumhq/ui/components/icon";
import { Html } from "effect/ui/html";
import { ArrowUpRight, Play } from "lucide";
import { dashboardUrl } from "#dashboard";

export const HeroLaunchRef = Html.ref("HeroLaunch", "a");

export type HeroProps<M> = {
	isInert: boolean;
	onLaunch: M;
	onWatch: M;
};

export function Hero<M>(
	h: Html.H<M>,
	{ isInert, onWatch, onLaunch }: HeroProps<M>,
) {
	const launch = ButtonLink(h, {
		href: dashboardUrl ?? "/#demo",
		class: "hero-launch",
	})
		.ref(HeroLaunchRef)
		.children(
			dashboardUrl ? "Open workspace" : "Try the demo",
			Icon(h, { icon: ArrowUpRight }),
		);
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
					dashboardUrl
						? launch
						: launch.on("click", onLaunch, { preventDefault: true }),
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
